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
    return persistAuth(await nativeApi.post<AuthPayload>("/auth/login", { identifier, password, deviceId }));
  },
  async verifyOtp(identifier: string, otp: string): Promise<AuthPayload> {
    return persistAuth(await nativeApi.post<AuthPayload>("/auth/verify-otp", { identifier, otp }));
  },
  async restore(): Promise<{ me: unknown; roles: unknown }> {
    if (!(await secureCredentials.getAccessToken())) throw new Error("No saved session.");
    const [me, roles] = await Promise.all([nativeApi.get("/auth/me"), nativeApi.get("/auth/roles")]);
    return { me, roles };
  },
  async switchRole(accountRoleId: number): Promise<AuthPayload> {
    const deviceId = await secureCredentials.getDeviceId();
    return persistAuth(await nativeApi.post<AuthPayload>("/auth/switch-role", { accountRoleId, deviceId }));
  },
  async logout(): Promise<void> {
    try { await nativeApi.post("/auth/logout"); }
    finally { await secureCredentials.clearSession(); }
  },
};
