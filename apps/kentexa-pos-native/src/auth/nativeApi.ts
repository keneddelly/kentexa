import { secureCredentials } from "./secureCredentials";

const API_BASE_URL = "https://api.kentexa.com";
const CLIENT_HEADER = "x-kentexa-client";
const REFRESH_HEADER = "x-kentexa-refresh";

type Json = Record<string, unknown>;

export class NativeApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "NativeApiError";
  }
}

let refreshInFlight: { generation: number; promise: Promise<boolean> } | null = null;
let sessionGeneration = 0;

/** Invalidates credentials writes from requests started before logout or a new login. */
function invalidateSession(): number {
  sessionGeneration += 1;
  // A new session must not wait for a refresh started under the old identity.
  // The old flight may finish, but its generation checks prevent credential writes.
  refreshInFlight = null;
  return sessionGeneration;
}

async function request<T>(path: string, init: RequestInit = {}, retry = true, expectedGeneration?: number): Promise<T> {
  const requestGeneration = expectedGeneration ?? sessionGeneration;
  if (requestGeneration !== sessionGeneration) throw new NativeApiError("SESSION_CHANGED", 401);
  const accessToken = await secureCredentials.getAccessToken();
  if (requestGeneration !== sessionGeneration) throw new NativeApiError("SESSION_CHANGED", 401);
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  const multipart = typeof FormData !== "undefined" && init.body instanceof FormData;
  if (multipart) headers.delete("Content-Type");
  else headers.set("Content-Type", "application/json");
  headers.set(CLIENT_HEADER, "app");
  if (accessToken && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${accessToken}`);
  if (path === "/auth/logout") {
    const refreshToken = await secureCredentials.getRefreshToken();
    if (refreshToken) headers.set(REFRESH_HEADER, refreshToken);
  }
  if (requestGeneration !== sessionGeneration) throw new NativeApiError("SESSION_CHANGED", 401);

  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  const body = await parseBody(response);
  if (requestGeneration !== sessionGeneration) throw new NativeApiError("SESSION_CHANGED", 401);
  if (response.status === 401 && retry && path !== "/auth/refresh" && path !== "/auth/login" && path !== "/auth/verify-otp" && path !== "/auth/logout") {
    if (requestGeneration === sessionGeneration) {
      const refreshed = await refreshSession();
      if (refreshed && requestGeneration === sessionGeneration) return request<T>(path, init, false, requestGeneration);
      if (requestGeneration !== sessionGeneration) throw new NativeApiError("SESSION_CHANGED", 401);
    }
  }
  if (!response.ok) throw new NativeApiError(messageFrom(body, response.status), response.status);
  const rotatedRefresh = response.headers.get(REFRESH_HEADER);
  if (rotatedRefresh && requestGeneration === sessionGeneration) {
    await secureCredentials.setRefreshTokenIfCurrent(rotatedRefresh, () => requestGeneration === sessionGeneration);
    if (requestGeneration !== sessionGeneration) throw new NativeApiError("SESSION_CHANGED", 401);
  }
  return body as T;
}

async function refreshSession(): Promise<boolean> {
  const refreshGeneration = sessionGeneration;
  if (refreshInFlight?.generation === refreshGeneration) return refreshInFlight.promise;

  const flight: { generation: number; promise: Promise<boolean> } = {
    generation: refreshGeneration,
    promise: Promise.resolve(false),
  };
  const work = (async () => {
    const refreshToken = await secureCredentials.getRefreshToken();
    if (!refreshToken || refreshGeneration !== sessionGeneration) return false;
    const headers = new Headers({ [CLIENT_HEADER]: "app", [REFRESH_HEADER]: refreshToken, Accept: "application/json" });
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, { method: "POST", headers });
    const body = await parseBody(response);
    if (!response.ok) {
      // Only an explicit rejected/expired refresh credential revokes the local session.
      // Server errors and rate limits are transient; retain credentials for a later retry.
      if (response.status === 401 || response.status === 403) {
        await secureCredentials.clearSessionIfCurrent(refreshToken, () => refreshGeneration === sessionGeneration);
      }
      return false;
    }
    if (!isRecord(body) || typeof body.accessToken !== "string") {
      // A malformed successful response is not proof that the saved credential is revoked.
      return false;
    }
    const rotated = response.headers.get(REFRESH_HEADER);
    if (refreshGeneration !== sessionGeneration) return false;
    const accessSaved = await secureCredentials.setAccessTokenIfCurrent(
      body.accessToken,
      () => refreshGeneration === sessionGeneration,
    );
    if (!accessSaved || refreshGeneration !== sessionGeneration) return false;
    if (rotated) {
      const refreshSaved = await secureCredentials.setRefreshTokenIfCurrent(
        rotated,
        () => refreshGeneration === sessionGeneration,
      );
      if (!refreshSaved || refreshGeneration !== sessionGeneration) return false;
    }
    return true;
  })();
  flight.promise = work.catch(() => {
    // Network failures must not destroy a still-valid offline session.
    return false;
  }).finally(() => {
    // An older flight must never clear a newer session's refresh operation.
    if (refreshInFlight === flight) refreshInFlight = null;
  });
  refreshInFlight = flight;
  return flight.promise;
}

async function parseBody(response: Response): Promise<unknown> {
  const raw = await response.text();
  if (!raw) return {};
  try { return JSON.parse(raw) as unknown; } catch { return { message: raw }; }
}

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messageFrom(body: unknown, status: number): string {
  if (isRecord(body)) {
    if (typeof body.message === "string" && body.message.trim()) return body.message.trim();
    if (Array.isArray(body.message)) {
      const messages = body.message.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
      if (messages.length) return messages.join(" · ");
    }
    if (typeof body.error === "string" && body.error.trim()) return body.error.trim();
  }
  return `Request failed (${status})`;
}

export const nativeApi = {
  get: <T>(path: string) => request<T>(path),
  uploadImages: async (files: Array<{ uri: string; name: string; type: string }>) => {
    const form = new FormData();
    for (const file of files) {
      // React Native 0.88 no longer accepts the legacy { uri, name, type }
      // FormData part shape. Resolve the local asset to a Blob and append it
      // using the standard multipart API instead.
      const assetResponse = await fetch(file.uri);
      if (!assetResponse.ok) {
        throw new Error(`Could not read selected photo (${assetResponse.status})`);
      }
      const blob = await assetResponse.blob();
      form.append("files", blob, file.name);
    }
    return request<{ urls: string[] }>("/upload/images", { method: "POST", body: form as unknown as BodyInit });
  },
  post: <T>(path: string, payload?: Json) => request<T>(path, { method: "POST", body: JSON.stringify(payload ?? {}) }),
  postForGeneration: <T>(path: string, payload: Json | undefined, generation: number) =>
    request<T>(path, { method: "POST", body: JSON.stringify(payload ?? {}) }, true, generation),
  request,
  invalidateSession,
  isSessionCurrent: (generation: number) => generation === sessionGeneration,
};
