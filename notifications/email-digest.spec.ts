import { digestSubjectFor, emailDigestToken, isDigestType, verifyEmailDigestToken } from './email-digest';

describe('social email digest helpers', () => {
  it('sends social events to the digest, not order or payment events', () => {
    expect(isDigestType('comment_reply')).toBe(true);
    expect(isDigestType('follow')).toBe(true);
    expect(isDigestType('order_paid')).toBe(false);
    expect(isDigestType('payout_released')).toBe(false);
  });

  it('accepts only the token made for that person with the same secret', () => {
    const token = emailDigestToken(42, 'secret');
    expect(verifyEmailDigestToken(token, 'secret')).toBe(42);
    expect(verifyEmailDigestToken(token, 'other')).toBeNull();
    expect(verifyEmailDigestToken('43.' + token.split('.')[1], 'secret')).toBeNull();
    expect(verifyEmailDigestToken(token, '')).toBeNull();
  });

  it('uses a singular or plural subject', () => {
    expect(digestSubjectFor(1)).toContain('Kuna');
    expect(digestSubjectFor(3)).toContain('3');
  });
});
