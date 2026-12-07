// A random id kept in this browser so guest activity (profile views, searches) can be
// recorded and later attached to the account when the person signs in on the same device.
// It holds no personal data. Every read and write is guarded: private windows and blocked
// storage simply mean no visitor id.

const KEY = 'kx_visitor_id';
const CLAIMED_KEY = 'kx_visitor_claimed';

export function getVisitorId() {
  try {
    let id = window.localStorage.getItem(KEY);
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      window.localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

export function wasClaimed(id) {
  try { return window.localStorage.getItem(CLAIMED_KEY) === id; } catch { return false; }
}

export function markClaimed(id) {
  try { window.localStorage.setItem(CLAIMED_KEY, id); } catch { /* no storage: asks again next time */ }
}
