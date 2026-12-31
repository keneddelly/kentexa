export type NativeRole = {
  accountRoleId: number;
  roleType: string;
  status: string;
  switchable: boolean;
  [key: string]: unknown;
};

export type NativeActiveContext = {
  userId: number;
  accountRoleId: number;
  roleType: string;
  contextVersion: number;
  workspaceId?: number | null;
  sellerId?: number | null;
  commerceProfileId?: number | null;
  displayName?: string | null;
  capabilities?: string[];
  [key: string]: unknown;
};

export type NativeAuthContext = {
  user: Record<string, unknown> | null;
  activeContext: NativeActiveContext;
  availableRoles: NativeRole[];
};

const positiveId = (value: unknown): value is number =>
  Number.isSafeInteger(Number(value)) && Number(value) > 0;

export function parseNativeAuthContext(value: unknown): NativeAuthContext {
  if (!value || typeof value !== "object") throw new Error("INVALID_AUTH_CONTEXT_RESPONSE");
  const data = value as Record<string, unknown>;
  const context = data.activeContext;
  if (!context || typeof context !== "object") throw new Error("INVALID_ACTIVE_CONTEXT");
  const raw = context as Record<string, unknown>;
  if (!positiveId(raw.userId) || !positiveId(raw.accountRoleId) ||
      typeof raw.roleType !== "string" || !raw.roleType.trim() ||
      !positiveId(raw.contextVersion)) {
    throw new Error("INVALID_ACTIVE_CONTEXT");
  }
  if (!Array.isArray(data.availableRoles)) throw new Error("INVALID_AVAILABLE_ROLES");
  const roles = data.availableRoles.map((item) => {
    if (!item || typeof item !== "object") throw new Error("INVALID_AVAILABLE_ROLE");
    const role = item as Record<string, unknown>;
    if (!positiveId(role.accountRoleId) || typeof role.roleType !== "string") {
      throw new Error("INVALID_AVAILABLE_ROLE");
    }
    return {
      ...role,
      accountRoleId: Number(role.accountRoleId),
      roleType: role.roleType,
      status: typeof role.status === "string" ? role.status : "unknown",
      switchable: role.switchable === true,
    } as NativeRole;
  });
  const activeContext = {
    ...raw,
    userId: Number(raw.userId),
    accountRoleId: Number(raw.accountRoleId),
    roleType: raw.roleType,
    contextVersion: Number(raw.contextVersion),
    workspaceId: positiveId(raw.workspaceId) ? Number(raw.workspaceId) : null,
    sellerId: positiveId(raw.sellerId) ? Number(raw.sellerId) : null,
    commerceProfileId: positiveId(raw.commerceProfileId) ? Number(raw.commerceProfileId) : null,
    capabilities: Array.isArray(raw.capabilities) ? raw.capabilities.filter((x): x is string => typeof x === "string") : [],
  } as NativeActiveContext;
  if (!roles.some((role) => role.accountRoleId === activeContext.accountRoleId)) {
    throw new Error("ACTIVE_ROLE_NOT_IN_AVAILABLE_ROLES");
  }
  return {
    user: data.user && typeof data.user === "object" ? data.user as Record<string, unknown> : null,
    activeContext,
    availableRoles: roles,
  };
}

/**
 * Stable local cache boundary. A missing business/workspace identifier remains explicit
 * (zero) and cannot accidentally match a different seller or role's cached data.
 */
export function createPosScopeKey(context: NativeActiveContext): string {
  return [
    context.userId,
    context.accountRoleId,
    context.contextVersion,
    context.workspaceId ?? 0,
    context.sellerId ?? 0,
    context.commerceProfileId ?? 0,
  ].join(":");
}

export function canSwitchToRole(roles: NativeRole[], accountRoleId: number): boolean {
  const target = roles.find((role) => role.accountRoleId === accountRoleId);
  return Boolean(target && target.status === "active" && target.switchable);
}
