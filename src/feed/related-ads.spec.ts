import { pickRelatedAds, wordsOf, qualifiesAsRelatedAd, RELATED_AD_MAX_ITEMS } from './related-ads';

describe('related ads (strict)', () => {
  it('keeps 3+ letter words, lowercased, and drops bare numbers', () => {
    expect([...wordsOf('Biashara ya GPS, na app 2026')].sort()).toEqual(['app', 'biashara', 'gps']);
  });

  it('qualifies with two whole-word matches in title or subcategory', () => {
    const postWords = wordsOf('tracking software for biashara ndogo');
    expect(qualifiesAsRelatedAd(postWords, null, { title: 'GPS tracking software kwa lori', subcategory: null, category: 'Vifaa' })).toBe(true);
  });

  it('does not qualify on a single match when the category differs', () => {
    const postWords = wordsOf('tracking software');
    expect(qualifiesAsRelatedAd(postWords, 'Teknolojia', { title: 'Simu tracking', subcategory: null, category: 'Vifaa' })).toBe(false);
  });

  it('qualifies on one match when the category is the same', () => {
    const postWords = wordsOf('tracking');
    expect(qualifiesAsRelatedAd(postWords, 'Teknolojia', { title: 'Simu tracking', subcategory: null, category: 'teknolojia' })).toBe(true);
  });

  it('does not match a word inside another word', () => {
    const postWords = wordsOf('tracking software');
    expect(qualifiesAsRelatedAd(postWords, null, { title: 'trackers software', subcategory: null, category: null })).toBe(false);
  });

  it('returns at most five ads, strongest match first, ties keep input order', () => {
    // Post words (3+ letters): tracking, software, lori, gps.
    const ads = [
      { id: 1, title: 'tracking', subcategory: null, category: null },            // 1 match: dropped
      { id: 2, title: 'tracking software', subcategory: null, category: null },   // 2
      { id: 3, title: 'software tracking lori gps', subcategory: null, category: null }, // 3
      { id: 4, title: 'software gps', subcategory: null, category: null },        // 1: dropped
      { id: 5, title: 'software lori', subcategory: null, category: null },       // 2
      { id: 6, title: 'tracking software lori', subcategory: null, category: null }, // 3
      { id: 7, title: 'tracking lori', subcategory: null, category: null },       // 2, cut by the limit
    ];
    const picked = pickRelatedAds('tracking software lori', '', null, ads);
    expect(picked.length).toBe(RELATED_AD_MAX_ITEMS);
    expect(picked[0].matchScore).toBe(3);
    expect(picked.map((a) => a.id)).toEqual([3, 6, 2, 5, 7]);
  });
});
