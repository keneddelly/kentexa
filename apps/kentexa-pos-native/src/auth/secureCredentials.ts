import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";

const ACCESS_TOKEN_KEY = "kx.pos.access-token";
const REFRESH_TOKEN_KEY = "kx.pos.refresh-token";
const DEVICE_ID_KEY = "kx.pos.device-id";
let deviceIdPromise: Promise<string> | null = null;
let sessionMutation: Promise<void> = Promise.resolve();

function withSessionMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = sessionMutation.then(operation, operation);
  sessionMutation = result.then(() => undefined, () => undefined);
  return result;
}

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

export const secureCredentials = {
  getAccessToken: () => SecureStore.getItemAsync(ACCESS_TOKEN_KEY, options),
  setAccessToken: (value: string) => withSessionMutation(() => SecureStore.setItemAsync(ACCESS_TOKEN_KEY, value, options)),
  setAccessTokenIfCurrent: (value: string, isCurrent: () => boolean): Promise<boolean> => withSessionMutation(async () => {
    if (!isCurrent()) return false;
    await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, value, options);
    return isCurrent();
  }),
  getRefreshToken: () => SecureStore.getItemAsync(REFRESH_TOKEN_KEY, options),
  setRefreshToken: (value: string) => withSessionMutation(() => SecureStore.setItemAsync(REFRESH_TOKEN_KEY, value, options)),
  setRefreshTokenIfCurrent: (value: string, isCurrent: () => boolean): Promise<boolean> => withSessionMutation(async () => {
    if (!isCurrent()) return false;
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, value, options);
    return isCurrent();
  }),
  getDeviceId: async (): Promise<string> => {
    // Share one in-flight read/create/write across concurrent login requests.
    // This prevents two callers from registering different device IDs on one install.
    if (!deviceIdPromise) {
      deviceIdPromise = (async () => {
        const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY, options);
        if (existing) return existing;
        const created = createDeviceId();
        await SecureStore.setItemAsync(DEVICE_ID_KEY, created, options);
        return created;
      })().catch((error) => {
        deviceIdPromise = null;
        throw error;
      });
    }
    return deviceIdPromise;
  },

  getCashierVerifier: async (scopeKey: string, userId: number): Promise<{ salt: string; pinHash: string } | null> => {
    const key = await cashierVerifierKey(scopeKey, userId);
    const raw = await SecureStore.getItemAsync(key, options);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { salt?: unknown; pinHash?: unknown };
      return typeof parsed.salt === "string" && typeof parsed.pinHash === "string"
        ? { salt: parsed.salt, pinHash: parsed.pinHash }
        : null;
    } catch { return null; }
  },
  setCashierVerifier: async (scopeKey: string, userId: number, verifier: { salt: string; pinHash: string }): Promise<void> => {
    const key = await cashierVerifierKey(scopeKey, userId);
    await SecureStore.setItemAsync(key, JSON.stringify(verifier), options);
  },
  clearCashierVerifier: async (scopeKey: string, userId: number): Promise<void> => {
    const key = await cashierVerifierKey(scopeKey, userId);
    await SecureStore.deleteItemAsync(key, options);
  },
  clearSession: (): Promise<void> => withSessionMutation(async () => {
    await Promise.all([
      SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY, options),
      SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY, options),
    ]);
  }),
  clearSessionIfCurrent: (expectedRefreshToken: string | null, isCurrent: () => boolean): Promise<boolean> => withSessionMutation(async () => {
    if (!isCurrent()) return false;
    const savedRefreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY, options);
    if (!isCurrent() || savedRefreshToken !== expectedRefreshToken) return false;
    await Promise.all([
      SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY, options),
      SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY, options),
    ]);
    return true;
  }),
};

function createDeviceId(): string {
  // Expo Crypto uses the platform cryptographic random source.
  return Crypto.randomUUID();
}

async function cashierVerifierKey(scopeKey: string, userId: number): Promise<string> {
  if (!scopeKey.trim() || !Number.isSafeInteger(userId) || userId <= 0) throw new Error("POS_CASHIER_SCOPE_REQUIRED");
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, scopeKey + ":" + userId);
  return "kx.pos.cashier." + digest.slice(0, 48);
}
