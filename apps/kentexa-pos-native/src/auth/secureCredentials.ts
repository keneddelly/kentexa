import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";

const ACCESS_TOKEN_KEY = "kx.pos.access-token";
const REFRESH_TOKEN_KEY = "kx.pos.refresh-token";
const DEVICE_ID_KEY = "kx.pos.device-id";

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

export const secureCredentials = {
  getAccessToken: () => SecureStore.getItemAsync(ACCESS_TOKEN_KEY, options),
  setAccessToken: (value: string) => SecureStore.setItemAsync(ACCESS_TOKEN_KEY, value, options),
  getRefreshToken: () => SecureStore.getItemAsync(REFRESH_TOKEN_KEY, options),
  setRefreshToken: (value: string) => SecureStore.setItemAsync(REFRESH_TOKEN_KEY, value, options),
  getDeviceId: async (): Promise<string> => {
    const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY, options);
    if (existing) return existing;
    const created = createDeviceId();
    await SecureStore.setItemAsync(DEVICE_ID_KEY, created, options);
    return created;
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
  clearSession: async (): Promise<void> => {
    await Promise.all([
      SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY, options),
      SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY, options),
    ]);
  },
};

function createDeviceId(): string {
  // Random per-install identifier; it is not derived from an account or device hardware ID.
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

async function cashierVerifierKey(scopeKey: string, userId: number): Promise<string> {
  if (!scopeKey.trim() || !Number.isSafeInteger(userId) || userId <= 0) throw new Error("POS_CASHIER_SCOPE_REQUIRED");
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, scopeKey + ":" + userId);
  return "kx.pos.cashier." + digest.slice(0, 48);
}
