import { isHoldout, isTreatment, shouldSendAccountReminder } from './ester-account-completion';

const DAY = 86400000;
const now = new Date('2026-12-16T07:00:00Z');
const base = {
  userId: 21, createdAt: new Date(now.getTime() - 2 * DAY), hasPhone: false, hasVerifiedEmail: false,
  sentCount: 0, lastSentAt: null, now,
};

describe('Ester account completion', () => {
  it('reminds eligible users in the 10% treatment cohort only', () => {
    expect(isTreatment(21)).toBe(true);
    expect(shouldSendAccountReminder(base)).toBe(true);
    expect(shouldSendAccountReminder({ ...base, userId: 22 })).toBe(false);
  });

  it('keeps the 10% holdout out of the messages', () => {
    expect(isHoldout(30)).toBe(true);
    expect(shouldSendAccountReminder({ ...base, userId: 30 })).toBe(false);
  });

  it('never reminds an account that has a phone or a verified email', () => {
    expect(shouldSendAccountReminder({ ...base, hasPhone: true })).toBe(false);
    expect(shouldSendAccountReminder({ ...base, hasVerifiedEmail: true })).toBe(false);
  });

  it('stops after two reminders and waits a week between them', () => {
    expect(shouldSendAccountReminder({ ...base, sentCount: 2 })).toBe(false);
    expect(shouldSendAccountReminder({ ...base, sentCount: 1, lastSentAt: new Date(now.getTime() - 2 * DAY) })).toBe(false);
    expect(shouldSendAccountReminder({ ...base, sentCount: 1, lastSentAt: new Date(now.getTime() - 8 * DAY) })).toBe(true);
  });

  it('only covers new signups from the pilot window', () => {
    expect(shouldSendAccountReminder({ ...base, createdAt: new Date(now.getTime() - 30 * DAY) })).toBe(false);
  });
});
