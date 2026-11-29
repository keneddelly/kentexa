/**
 * Strict matching for "Matangazo yanayohusiana" under a post (owner approved 2026-11-29: option A,
 * classified ads, strict). Pure functions, no I/O.
 *
 * Words are 4+ letters, compared as whole words. An ad qualifies only when:
 *   - at least two words of the post appear in the ad's title or subcategory, or
 *   - the ad's category equals the post's category and at least one word matches.
 */

export const RELATED_AD_MIN_WORD = 4;
export const RELATED_AD_MAX_ITEMS = 4;

export function wordsOf(text: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const w of String(text || '').toLowerCase().split(/[^\p{L}]+/u)) {
    if (w.length >= RELATED_AD_MIN_WORD) out.add(w);
  }
  return out;
}

export interface RelatedAdCandidate {
  title: string | null;
  subcategory: string | null;
  category: string | null;
}

/** Number of post words found as whole words in the ad's title or subcategory. */
export function adMatchScore(postWords: Set<string>, postCategory: string | null, ad: RelatedAdCandidate): number {
  const adWords = wordsOf(`${ad.title || ''} ${ad.subcategory || ''}`);
  let score = 0;
  for (const w of postWords) if (adWords.has(w)) score += 1;
  return score;
}

export function qualifiesAsRelatedAd(postWords: Set<string>, postCategory: string | null, ad: RelatedAdCandidate): boolean {
  const score = adMatchScore(postWords, postCategory, ad);
  const sameCategory = !!postCategory && !!ad.category && postCategory.toLowerCase() === ad.category.toLowerCase();
  return score >= 2 || (sameCategory && score >= 1);
}

/** Keeps qualifying ads, strongest first, at most RELATED_AD_MAX_ITEMS. Input order breaks ties (newest first). */
export function pickRelatedAds<T extends RelatedAdCandidate>(
  postTitle: string | null, postBody: string | null, postCategory: string | null, ads: T[],
): (T & { matchScore: number })[] {
  const postWords = wordsOf(`${postTitle || ''} ${postBody || ''}`);
  return ads
    .filter((ad) => qualifiesAsRelatedAd(postWords, postCategory, ad))
    .map((ad) => ({ ...ad, matchScore: adMatchScore(postWords, postCategory, ad) }))
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, RELATED_AD_MAX_ITEMS);
}
