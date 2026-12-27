import * as SecureStore from "expo-secure-store";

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
