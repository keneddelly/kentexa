import { digestToken, verifyDigestToken, groupDigest, escapeHtml, DigestPostRow } from './follower-digest';

const SECRET = 'test-secret';

describe('follower digest helpers', () => {
  it('a genuine unsubscribe token returns its user id', () => {
    const t = digestToken(42, SECRET);
    expect(verifyDigestToken(t, SECRET)).toBe(42);
  });

  it('a forged, edited or foreign-secret token is refused', () => {
    const t = digestToken(42, SECRET);
    expect(verifyDigestToken(t.replace(/^42\./, '43.'), SECRET)).toBeNull();
    expect(verifyDigestToken(t, 'other-secret')).toBeNull();
    expect(verifyDigestToken('', SECRET)).toBeNull();
    expect(verifyDigestToken('abc', SECRET)).toBeNull();
    expect(verifyDigestToken('0.xyz', SECRET)).toBeNull();
  });

  it('escapes HTML in titles and business names', () => {
    expect(escapeHtml('<script>"a"&\'b\'</script>')).toBe('&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;');
  });

  it('groups posts per business, keeps 3 titles each, and caps businesses at 5', () => {
    const rows: DigestPostRow[] = [];
    for (let biz = 1; biz <= 7; biz++) {
      for (let p = 1; p <= 4; p++) rows.push({ id: biz * 10 + p, title: `P${biz}-${p}`, commerceProfileId: biz, bizName: `Biz ${biz}` });
    }
    const sections = groupDigest(rows);
    expect(sections).toHaveLength(5);
    expect(sections[0]).toMatchObject({ commerceProfileId: 1, bizName: 'Biz 1', count: 4 });
    expect(sections[0].posts).toHaveLength(3);
  });

  it('a business with no name still shows a label', () => {
    const [s] = groupDigest([{ id: 1, title: 'x', commerceProfileId: 9, bizName: '' }]);
    expect(s.bizName).toBe('Biashara');
  });
});
