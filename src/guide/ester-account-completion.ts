/**
 * Ester (the Kentexa Guide) asks new users who have no phone and no verified email to add one.
 * Approved by the owner 2026-12-16 (docs/KENTEXA_INBOX_GUIDE_DESIGN.md, section 9.1).
 * Rules only: no AI decides who is contacted.
 */
export const ESTER_PILOT_DAYS = 14;        // pilot covers new signups from the last 14 days
export const ESTER_MAX_REMINDERS = 2;      // at most two reminders per account
export const ESTER_REMINDER_GAP_DAYS = 7;  // at least a week between reminders
export const ESTER_HOLDOUT_MOD = 10;       // every 10th account is the holdout and gets nothing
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

export function shouldSendAccountReminder(i: AccountCompletionInput): boolean {
  if (isHoldout(i.userId)) return false;
  if (i.hasPhone || i.hasVerifiedEmail) return false;
  if (i.now.getTime() - i.createdAt.getTime() > ESTER_PILOT_DAYS * DAY_MS) return false;
  if (i.sentCount >= ESTER_MAX_REMINDERS) return false;
  if (i.lastSentAt && i.now.getTime() - i.lastSentAt.getTime() < ESTER_REMINDER_GAP_DAYS * DAY_MS) return false;
  return true;
}

export const ESTER_REMINDER = {
  title: 'Ester: ongeza barua pepe au simu',
  body: 'Ongeza barua pepe au namba ya simu kwenye akaunti yako. Itakusaidia kupata risiti, kurejesha nenosiri na kupata arifa hata app ikiwa imefungwa. Nikuonyeshe jinsi? Gusa hapa.',
  actionPage: 'MyProfile',
};
