import { pickRelatedAds, wordsOf, qualifiesAsRelatedAd, RELATED_AD_MAX_ITEMS } from './related-ads';

describe('related ads', () => {
  it('keeps 3+ letter words, lowercased, and drops bare numbers', () => {
    expect([...wordsOf('Biashara ya GPS, na app 2026')].sort()).toEqual(['app', 'biashara', 'gps']);
  });

  it('qualifies with two whole-word matches in title or subcategory', () => {
    const postWords = wordsOf('tracking software for biashara ndogo');
    expect(qualifiesAsRelatedAd(postWords, null, { title: 'GPS tracking software kwa lori', subcategory: null, category: 'Vifaa' })).toBe(true);
  });

  it('qualifies on a single word or topic match, so suggestions do not disappear', () => {
    const postWords = wordsOf('tracking software');
    expect(qualifiesAsRelatedAd(postWords, 'Teknolojia', { title: 'Simu tracking', subcategory: null, category: 'Vifaa' })).toBe(true);
  });

  it('does not qualify when no word or topic overlaps', () => {
    const postWords = wordsOf('tracking software');
    expect(qualifiesAsRelatedAd(postWords, null, { title: 'Kitabu cha hadithi', subcategory: null, category: 'Vitabu' })).toBe(false);
  });

  it('returns at most five ads, strongest match first, ties keep input order', () => {
    const ads = [
      { id: 1, title: 'tracking', subcategory: null, category: null },
      { id: 2, title: 'tracking software', subcategory: null, category: null },
      { id: 3, title: 'software tracking lori gps', subcategory: null, category: null },
      { id: 4, title: 'software gps', subcategory: null, category: null },
      { id: 5, title: 'software lori', subcategory: null, category: null },
      { id: 6, title: 'tracking software lori', subcategory: null, category: null },
      { id: 7, title: 'tracking lori', subcategory: null, category: null },
    ];
    const picked = pickRelatedAds('tracking software lori', '', null, ads);
    expect(picked.length).toBe(RELATED_AD_MAX_ITEMS);
    expect(picked[0].matchScore).toBe(15);
    expect(picked.map((a) => a.id)).toEqual([3, 6, 2, 4, 5]);
  });
});
