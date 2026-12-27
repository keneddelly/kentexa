import { nativeApi } from "./nativeApi";
import { secureCredentials } from "./secureCredentials";

type AuthPayload = { accessToken?: string; activeContext?: unknown; availableRoles?: unknown[]; user?: unknown; [key: string]: unknown };

async function persistAuth(payload: AuthPayload): Promise<AuthPayload> {
  if (typeof payload.accessToken !== "string" || !payload.accessToken) throw new Error("Authentication response did not include an access token.");
  await secureCredentials.setAccessToken(payload.accessToken);
  return payload;
}

export const authService = {
  async login(identifier: string, password: string): Promise<AuthPayload> {
    const deviceId = await secureCredentials.getDeviceId();
    const result = await nativeApi.post<AuthPayload>("/auth/login", { identifier, password, deviceId });
    return persistAuth(result);
  },
  async verifyOtp(payload: Record<string, unknown>): Promise<AuthPayload> {
    const deviceId = await secureCredentials.getDeviceId();
    return persistAuth(await nativeApi.post<AuthPayload>("/auth/verify-otp", { ...payload, deviceId }));
  },
  async restore(): Promise<{ me: unknown; roles: unknown }> {
    const accessToken = await secureCredentials.getAccessToken();
    if (!accessToken) throw new Error("No saved session.");
    const [me, roles] = await Promise.all([nativeApi.get("/auth/me"), nativeApi.get("/auth/roles")]);
    return { me, roles };
  },
  async switchRole(payload: Record<string, unknown>): Promise<AuthPayload> {
    const result = await nativeApi.post<AuthPayload>("/auth/switch-role", payload);
    return persistAuth(result);
  },
  async logout(): Promise<void> {
    try { await nativeApi.post("/auth/logout"); }
    finally { await secureCredentials.clearSession(); }
  },
};
