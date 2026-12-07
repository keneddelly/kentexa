/**
 * visits.js — counts browser sessions on this device so that first-time visitors are not
 * shown extra popups (owner approved 2026-12-07: one popup at most in a first session; the
 * language choice is the only one). Read once at load, so a page never changes mid-session.
 */
const COUNT_KEY = 'kx_visits';
const SESSION_KEY = 'kx_visit_counted';

const readCount = () => {
  try { return Number(localStorage.getItem(COUNT_KEY) || 0) || 0; } catch { return 0; }
};

// Sessions before this one. 0 = first visit on this device.
const sessionsBefore = (() => {
  const before = readCount();
  try {
    if (!sessionStorage.getItem(SESSION_KEY)) {
      sessionStorage.setItem(SESSION_KEY, '1');
      localStorage.setItem(COUNT_KEY, String(before + 1));
    }
  } catch { /* storage blocked: treat as first visit */ }
  return before;
})();

/** True from the second session on this device. */
export const isReturningVisitor = () => sessionsBefore >= 1;
