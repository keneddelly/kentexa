/**
 * Ester account-completion reminder pilot.
 * Only an explicit server-side feature flag enables sending. Of each 10 user-id
 * buckets, bucket 1 is treatment and bucket 0 is holdout; all other buckets
 * receive no pilot reminders.
 */
export const ESTER_PILOT_DAYS = 14;
export const ESTER_MAX_REMINDERS = 2;
export const ESTER_REMINDER_GAP_DAYS = 7;
export const ESTER_HOLDOUT_MOD = 10;
export const ESTER_ACTION = 'ester_account_completion';

export interface AccountCompletionInput {
  userId: number;
  createdAt: Date;
  hasPhone: boolean;
  hasVerifiedEmail: boolean;
  sentCount: number;
  lastSentAt: Date | null;
  now: Date;
}

const DAY_MS = 86400000;

export function isHoldout(userId: number): boolean {
  return userId % ESTER_HOLDOUT_MOD === 0;
}

export function isTreatment(userId: number): boolean {
  return userId % ESTER_HOLDOUT_MOD === 1;
}

export function shouldSendAccountReminder(i: AccountCompletionInput): boolean {
  if (!isTreatment(i.userId)) return false;
  if (i.hasPhone || i.hasVerifiedEmail) return false;
  if (i.now.getTime() - i.createdAt.getTime() > ESTER_PILOT_DAYS * DAY_MS) return false;
  if (i.sentCount >= ESTER_MAX_REMINDERS) return false;
  if (i.lastSentAt && i.now.getTime() - i.lastSentAt.getTime() < ESTER_REMINDER_GAP_DAYS * DAY_MS) return false;
  return true;
}

export const ESTER_REMINDER = {
  title: 'Ester: ongeza barua pepe au simu',
  body: 'Ongeza barua pepe au namba ya simu kwenye akaunti yako. Itakusaidia kupata risiti, kurejesha nenosiri na kupata arifa hata app ikiwa imefungwa. Nikuonyeshe jinsi? Gusa hapa.',
  actionPage: 'KentexaGuide',
};
