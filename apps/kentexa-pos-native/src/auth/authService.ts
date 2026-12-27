import { nativeApi } from "./nativeApi";
import { secureCredentials } from "./secureCredentials";
import { parseNativeAuthContext, type NativeAuthContext } from "./roleContext";

type AuthPayload = NativeAuthContext & {
  accessToken: string;
  [key: string]: unknown;
};

async function persistAuth(payload: unknown, expectedRoleId?: number): Promise<AuthPayload> {
  if (!payload || typeof payload !== "object") throw new Error("INVALID_AUTH_RESPONSE");
  const raw = payload as Record<string, unknown>;
  if (typeof raw.accessToken !== "string" || !raw.accessToken) {
    throw new Error("AUTH_RESPONSE_MISSING_ACCESS_TOKEN");
  }
  // Validate context before making the new bearer token authoritative.
  const parsed = parseNativeAuthContext(raw);
  // Never persist a token for a role switch until the server confirms the
  // requested role. A malformed/mismatched response must not replace the
  // previously valid session credential.
  if (expectedRoleId !== undefined && parsed.activeContext.accountRoleId !== expectedRoleId) {
    throw new Error("SWITCH_CONTEXT_MISMATCH");
  }
  nativeApi.invalidateSession();
  await secureCredentials.setAccessToken(raw.accessToken);
  return { ...raw, ...parsed, accessToken: raw.accessToken } as AuthPayload;
}

export const authService = {
  async login(identifier: string, password: string): Promise<AuthPayload> {
    const deviceId = await secureCredentials.getDeviceId();
    return persistAuth(await nativeApi.post("/auth/login", { identifier, password, deviceId }));
  },

  async verifyOtp(identifier: string, otp: string): Promise<AuthPayload> {
    return persistAuth(await nativeApi.post("/auth/verify-otp", { identifier, otp }));
  },

  async restore(): Promise<NativeAuthContext> {
    if (!(await secureCredentials.getAccessToken())) throw new Error("NO_SAVED_SESSION");
    const me = await nativeApi.get<Record<string, unknown>>("/auth/me");
    const roles = await nativeApi.get<Record<string, unknown>>("/auth/roles");
    return parseNativeAuthContext({
      user: me.user,
      activeContext: me.activeContext,
      availableRoles: roles.availableRoles,
    });
  },

  async switchRole(accountRoleId: number): Promise<AuthPayload> {
    const deviceId = await secureCredentials.getDeviceId();
    return persistAuth(await nativeApi.post("/auth/switch-role", { accountRoleId, deviceId }), accountRoleId);
  },

  async logout(): Promise<void> {
    // Invalidate refreshes and late response-header writes before contacting
    // the server. A newer login that starts while logout is pending must survive.
    const logoutGeneration = nativeApi.invalidateSession();
    const logoutRefreshToken = await secureCredentials.getRefreshToken();
    try { await nativeApi.post("/auth/logout"); }
    finally {
      if (logoutRefreshToken) {
        await secureCredentials.clearSessionIfCurrent(
          logoutRefreshToken,
          () => nativeApi.isSessionCurrent(logoutGeneration),
        );
      }
    }
  },
};
