import en from './en.json';
import sw from './sw.json';
import fr from './fr.json';

// The related-posts section must exist in every language with the same keys,
// so no screen shows a raw key or a missing sentence.
test('related section has the same keys in English, Swahili and French', () => {
  for (const section of ['related', 'series', 'home_feed', 'live']) {
    const keys = (o) => Object.keys(o[section] || {}).sort();
    expect(keys(en).length).toBeGreaterThan(0);
    expect(keys(sw)).toEqual(keys(en));
    expect(keys(fr)).toEqual(keys(en));
  }
});

test('related section has no empty text in any language', () => {
  for (const lang of [en, sw, fr]) {
    for (const section of [lang.related || {}, lang.series || {}, lang.home_feed || {}, lang.live || {}]) {
      for (const v of Object.values(section)) {
        expect(typeof v === 'string' && v.trim().length > 0).toBe(true);
      }
    }
  }
});
