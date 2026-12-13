// Add-email prompt (owner approved 2026-12-13): after a signed-in person first takes part (a comment
// or reply), and as a weekly reminder on Home, ask for an email. Email is used for notifications,
// messages and replies. Snoozed for 7 days on this phone when they say "Sio sasa".

const SNOOZE_KEY = 'kx_email_prompt_snooze';
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export const shouldAskForEmail = (user, now = Date.now()) => {
  if (!user || !user.id || user.emailVerifiedAt) return false;
  try {
    const until = Number(window.localStorage.getItem(SNOOZE_KEY) || 0);
    return !(until && until > now);
  } catch {
    return true;
  }
};

export const snoozeEmailPrompt = () => {
  try { window.localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS)); } catch { /* storage off */ }
};

/** Called after a comment or reply is saved. App.js decides whether to show the prompt. */
export const announceParticipation = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('kx:participated'));
};
