import { seriesEmailToken, verifySeriesEmailToken } from './series-email-token';

describe('series email unsubscribe token', () => {
  const secret = 'test-secret-that-is-not-used-in-production';

  it('signs and verifies a subscription scoped to one series', () => {
    const token = seriesEmailToken(42, 7, secret);
    expect(verifySeriesEmailToken(token, secret)).toEqual({ subscriptionId: 42, seriesId: 7 });
  });

  it('rejects tampering, another secret, and malformed ids', () => {
    const token = seriesEmailToken(42, 7, secret);
    expect(verifySeriesEmailToken(token.replace('42.', '43.'), secret)).toBeNull();
    expect(verifySeriesEmailToken(token, 'wrong-secret')).toBeNull();
    expect(verifySeriesEmailToken('0.7.invalid', secret)).toBeNull();
    expect(verifySeriesEmailToken('', secret)).toBeNull();
  });
});
