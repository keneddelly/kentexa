import { APPROVAL_TTL_MS, checkSendAllowed, contentHash, normalizeRecipient, scoreLead } from './growth-rules';

describe('growth scoring', () => {
  it('sums points and places the lead in its band', () => {
    const r = scoreLead({
      active_business: { points: 20, evidence: 'Posts weekly, last 3 days' },
      product_fit: { points: 20, evidence: 'Sells online with no storefront' },
      online_presence: { points: 15, evidence: 'Public Instagram page' },
      discovery_opportunity: { points: 15, evidence: 'Customers ask in comments' },
      seller_potential: { points: 15, evidence: 'Ships orders' },
      contact_channel: { points: 10, evidence: 'Public business contact on page' },
      partnership_potential: { points: 5, evidence: 'Works with delivery riders' },
    });
    expect(r.total).toBe(100);
    expect(r.band).toBe('high');
  });

  it('caps each dimension at its maximum', () => {
    const r = scoreLead({ active_business: { points: 99, evidence: 'x' } });
    expect(r.breakdown.active_business.points).toBe(20);
  });

  it('refuses points without evidence, and unknown dimensions', () => {
    expect(() => scoreLead({ active_business: { points: 10, evidence: '' } })).toThrow('evidence required');
    expect(() => scoreLead({ invented: { points: 1, evidence: 'x' } })).toThrow('unknown score dimension');
  });

  it('gives zero for missing dimensions and the lowest band for an empty lead', () => {
    const r = scoreLead({});
    expect(r.total).toBe(0);
    expect(r.band).toBe('low');
  });
});

describe('growth approval gate', () => {
  const base = { recipient: 'https://instagram.com/duka', platform: 'instagram', action: 'comment' };
  const hash = contentHash({ ...base, body: 'Habari, Kentexa inaweza kusaidia duka lako.' });
  const live = { ...base, contentHash: hash, expiresAt: new Date(Date.now() + APPROVAL_TTL_MS), revoked: false };

  it('allows a send that matches the approval exactly', () => {
    expect(checkSendAllowed(live, { ...base, contentHash: hash }).ok).toBe(true);
  });

  it('refuses with no approval, a revoked one, an expired one, and any change', () => {
    expect(checkSendAllowed(null, { ...base, contentHash: hash })).toEqual({ ok: false, reason: 'no_approval' });
    expect(checkSendAllowed({ ...live, revoked: true }, { ...base, contentHash: hash })).toEqual({ ok: false, reason: 'revoked' });
    expect(checkSendAllowed({ ...live, expiresAt: new Date(Date.now() - 1000) }, { ...base, contentHash: hash })).toEqual({ ok: false, reason: 'expired' });
    expect(checkSendAllowed(live, { ...base, recipient: 'https://instagram.com/other', contentHash: hash })).toEqual({ ok: false, reason: 'mismatch' });
    expect(checkSendAllowed(live, { ...base, platform: 'tiktok', contentHash: hash })).toEqual({ ok: false, reason: 'mismatch' });
    expect(checkSendAllowed(live, { ...base, action: 'direct_message', contentHash: hash })).toEqual({ ok: false, reason: 'mismatch' });
    expect(checkSendAllowed(live, { ...base, contentHash: contentHash({ ...base, body: 'Maneno tofauti kabisa hapa.' }) })).toEqual({ ok: false, reason: 'mismatch' });
  });

  it('treats any word change as a new content version', () => {
    expect(contentHash({ ...base, body: 'Habari' })).not.toBe(contentHash({ ...base, body: 'Habari!' }));
  });

  it('normalises recipients for matching', () => {
    expect(normalizeRecipient(' https://Instagram.com/Duka/ ')).toBe('https://instagram.com/duka');
  });
});
