/**
 * Content-to-commerce matching V2.
 *
 * Deterministic, topic-aware matching for related classified ads, products and services.
 * No AI call is made during the visitor request. Swahili/English aliases are expanded
 * from a small, maintained topic vocabulary, then candidates are ranked by field.
 */

export const RELATED_AD_MIN_WORD = 3;
export const RELATED_AD_MAX_ITEMS = 5;
/** Minimum score for a suggestion. One matching word or topic is enough; ranking still puts the strongest first. */
export const RELATED_AD_MIN_SCORE = 1;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'why', 'how', 'are', 'was', 'were',
  'into', 'your', 'you', 'our', 'their', 'about', 'before', 'after', 'when', 'where', 'which',
  'kwa', 'kama', 'katika', 'hivyo', 'hii', 'hizi', 'hilo', 'hapo', 'yako', 'zako', 'zaidi',
  'sana', 'bila', 'baada', 'kabla', 'jinsi', 'ambayo', 'ambazo', 'unaweza', 'wanaweza',
]);

// Alias groups intentionally cover common English and Swahili wording used in
// article titles, listing names and business enrichment keywords.
const TOPIC_GROUPS: string[][] = [
  ['camera', 'cameras', 'kamera', 'kameras', 'cctv', 'security camera', 'security cameras', 'surveillance camera', 'surveillance cameras', 'video camera', 'ip camera', 'analog camera', 'camera za usalama', 'kamera za usalama', 'camera ya ulinzi', 'kamera ya ulinzi', 'night vision', 'infrared', 'ir camera', 'dvr', 'nvr'],
  ['gps', 'tracker', 'tracking', 'trackers', 'vehicle tracking', 'asset tracking', 'location tracking', 'ufuatiliaji', 'ufuatiliaji wa gari', 'ufuatiliaji wa mali', 'gari tracker'],
  ['logistics', 'shipping', 'delivery', 'transport', 'cargo', 'parcel', 'freight', 'mzigo', 'usafirishaji', 'usafiri', 'courier', 'waybill'],
  ['agriculture', 'farming', 'farm', 'kilimo', 'mkulima', 'crop', 'mazao', 'irrigation', 'umwagiliaji', 'seed', 'mbegu', 'fertilizer', 'mbolea'],
  ['livestock', 'animal', 'cattle', 'goat', 'sheep', 'poultry', 'farming livestock', 'ufugaji', 'mifugo', 'ngombe', 'mbuzi', 'kuku'],
  ['restaurant', 'food', 'fast food', 'catering', 'meal', 'kitchen', 'chakula', 'mgahawa', 'restaurant business', 'upishi'],
  ['business', 'businesses', 'entrepreneur', 'entrepreneurship', 'biashara', 'mfanyabiashara', 'marketing', 'sales', 'selling', 'uuzaji', 'advertising', 'matangazo'],
  ['phone', 'phones', 'smartphone', 'mobile', 'simu', 'simu janja', 'android', 'iphone'],
  ['computer', 'computers', 'laptop', 'desktop', 'pc', 'technology', 'tech', 'teknolojia', 'software', 'programming', 'coding'],
  ['beauty', 'cosmetics', 'salon', 'hair', 'skincare', 'makeup', 'urembo', 'saluni', 'nywele', 'vipodozi'],
  ['construction', 'building', 'hardware', 'tools', 'fundi', 'ujenzi', 'vifaa vya ujenzi', 'cement', 'simiti'],
  ['clothing', 'clothes', 'fashion', 'shoes', 'dress', 'wear', 'nguo', 'viatu', 'mavazi'],
  ['education', 'school', 'learning', 'training', 'course', 'elimu', 'shule', 'mafunzo'],
  ['health', 'medical', 'medicine', 'clinic', 'hospital', 'afya', 'daktari', 'hospitali'],
];

function normalizeText(text: string | null | undefined): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function wordsOf(text: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const w of normalizeText(text).split(/\s+/u)) {
    if (w.length >= RELATED_AD_MIN_WORD && !STOP_WORDS.has(w) && !/^\d+$/u.test(w)) out.add(w);
  }
  return out;
}

function groupMatches(normalized: string, group: string[]): boolean {
  return group.some((alias) => {
    const n = normalizeText(alias);
    return n.length > 0 && (normalized === n || normalized.includes(` ${n} `) || normalized.startsWith(`${n} `) || normalized.endsWith(` ${n}`));
  });
}

/** Expands a text into matching words plus known English/Swahili topic aliases. */
export function expandedTerms(text: string | null | undefined): Set<string> {
  const normalized = ` ${normalizeText(text)} `;
  const terms = wordsOf(text);
  for (const group of TOPIC_GROUPS) {
    if (groupMatches(normalized, group)) {
      for (const alias of group) for (const word of wordsOf(alias)) terms.add(word);
    }
  }
  return terms;
}

/** Expanded text for SQL keyword/use-case matching against pre-enriched profiles. */
export function expandTopicText(text: string | null | undefined): string {
  return Array.from(expandedTerms(text)).join(' ');
}

export interface RelatedAdCandidate {
  title: string | null;
  subcategory: string | null;
  category: string | null;
}

function matchedTopicGroups(text: string | null | undefined): Set<number> {
  const normalized = ` ${normalizeText(text)} `;
  const matches = new Set<number>();
  TOPIC_GROUPS.forEach((group, index) => {
    if (groupMatches(normalized, group)) matches.add(index);
  });
  return matches;
}

function topicScore(postTopics: Set<number>, ad: RelatedAdCandidate): number {
  const titleTopics = matchedTopicGroups(ad.title);
  const subcategoryTopics = matchedTopicGroups(ad.subcategory);
  const categoryTopics = matchedTopicGroups(ad.category);
  let score = 0;
  for (const topic of postTopics) {
    if (titleTopics.has(topic)) score += 3;
    else if (subcategoryTopics.has(topic)) score += 2;
    else if (categoryTopics.has(topic)) score += 1;
  }
  return score;
}

/** Scores literal word overlaps only; topic aliases are scored once per topic separately. */
export function adMatchScore(postWords: Set<string>, postCategory: string | null, ad: RelatedAdCandidate, postTopics: Set<number> = new Set()): number {
  const titleWords = wordsOf(ad.title);
  const subcategoryWords = wordsOf(ad.subcategory);
  const categoryWords = wordsOf(ad.category);
  let score = 0;
  for (const w of postWords) {
    if (titleWords.has(w)) score += 3;
    else if (subcategoryWords.has(w)) score += 2;
    else if (categoryWords.has(w)) score += 1;
  }
  score += topicScore(postTopics, ad);
  const postCategoryWords = wordsOf(postCategory);
  const exactCategory = postCategoryWords.size > 0 && Array.from(postCategoryWords).some((w) => categoryWords.has(w));
  if (exactCategory) score += 2;
  return score;
}

export function qualifiesAsRelatedAd(postWords: Set<string>, postCategory: string | null, ad: RelatedAdCandidate): boolean {
  return adMatchScore(postWords, postCategory, ad) >= RELATED_AD_MIN_SCORE;
}

/** Keeps qualifying candidates strongest-first; original order breaks ties (newest first). */
export function pickRelatedAds<T extends RelatedAdCandidate>(
  postTitle: string | null, postBody: string | null, postCategory: string | null, ads: T[],
): (T & { matchScore: number })[] {
  const postText = `${postTitle || ''} ${postBody || ''}`;
  const postWords = wordsOf(postText);
  const postTopics = matchedTopicGroups(postText);
  return ads
    .filter((ad) => adMatchScore(postWords, postCategory, ad, postTopics) >= RELATED_AD_MIN_SCORE)
    .map((ad) => ({ ...ad, matchScore: adMatchScore(postWords, postCategory, ad, postTopics) }))
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, RELATED_AD_MAX_ITEMS);
}
