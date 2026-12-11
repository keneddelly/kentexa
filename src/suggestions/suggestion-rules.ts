/**
 * Suggestions engine, phase 1 (docs/KENTEXA_SUGGESTIONS_ENGINE.md, approved 2026-12-11).
 * Pure rules: deterministic, no AI, no database. Input is the person's own activity summary.
 */

/** Rules that may run. Disabling a rule here turns it off without a deploy. */
export const ENABLED_RULES = ['topic_community', 'series_from_topic', 'unanswered_customer', 'store_profile', 'product_details', 'service_price', 'low_stock', 'first_photo'] as const;

export const UNANSWERED_HOURS = 4; // customer waiting this long without a reply gets a card
export type RuleKey = (typeof ENABLED_RULES)[number];

export const TOPIC_THRESHOLD = 3; // posts on one topic in the window before we suggest a community
export const WINDOW_DAYS = 30;
export const SUGGESTION_COOLDOWN_DAYS = 30;

export interface Suggestion {
  ruleKey: RuleKey;
  scopeId: string; // what the suggestion is about, e.g. the topic key
  title: string;
  body: string;
  action: { label: string; page: string; params?: Record<string, unknown> };
}

export interface TopicCount { topic: string; posts: number }
export interface CommunityRef { id: number; name: string; topicKey: string }
export interface Summary {
  topics: TopicCount[];
  topicLabels: Record<string, string>;
  communities: CommunityRef[];
  seriesTopics: string[]; // topics already covered by one of the person's series
  postsWithPhoto: number;
  postsTotal: number;
  // Phase 2 (commerce). Optional: absent means "nothing to check" for this person.
  commerce?: { products: number; services: number; hasStoreWhatsApp: boolean; hasStoreLocation: boolean };
  productsNeedingDetails?: { id: number; name: string; noPrice: boolean; noPhoto: boolean }[];
  servicesNeedingPrice?: { id: number; title: string }[];
  lowStock?: { id: number; name: string; stock: number }[];
  // Conversations whose latest message is from the customer and is older than UNANSWERED_HOURS. Ids only, never content.
  unanswered?: { conversationId: number }[];
}

const ENABLED = new Set<string>(ENABLED_RULES);

/** Pick at most one suggestion for the workspace, skipping dismissed ones. */
export function pickSuggestion(summary: Summary, dismissed: Set<string>): Suggestion | null {
  const candidates: Suggestion[] = [];

  if (ENABLED.has('topic_community')) {
    const top = [...summary.topics].filter((t) => t.posts >= TOPIC_THRESHOLD).sort((a, b) => b.posts - a.posts);
    for (const t of top) {
      const label = summary.topicLabels[t.topic] || t.topic;
      const existing = summary.communities.find((c) => c.topicKey === t.topic);
      if (existing) {
        candidates.push({
          ruleKey: 'topic_community', scopeId: t.topic,
          title: `Jiunge na jumuiya ya ${label}`,
          body: `Umeandika kuhusu ${label} mara ${t.posts} katika siku ${WINDOW_DAYS} zilizopita. Jumuiya hii inakusanya watu wenye mada hiyo.`,
          action: { label: 'Fungua jumuiya', page: `Community-${existing.id}` },
        });
      } else {
        candidates.push({
          ruleKey: 'topic_community', scopeId: t.topic,
          title: `Unda jumuiya ya ${label}?`,
          body: `Umeandika kuhusu ${label} mara ${t.posts} katika siku ${WINDOW_DAYS} zilizopita. Jumuiya inakusanya watu wote wenye mada hiyo.`,
          action: { label: 'Unda jumuiya', page: 'CreateCommunity', params: { topicKey: t.topic } },
        });
      }
    }
  }

  if (ENABLED.has('series_from_topic')) {
    const covered = new Set(summary.seriesTopics);
    const top = [...summary.topics].filter((t) => t.posts >= TOPIC_THRESHOLD && !covered.has(t.topic)).sort((a, b) => b.posts - a.posts);
    for (const t of top) {
      const label = summary.topicLabels[t.topic] || t.topic;
      candidates.push({
        ruleKey: 'series_from_topic', scopeId: t.topic,
        title: `Panga machapisho ya ${label} kama mfululizo`,
        body: `Umeandika kuhusu ${label} mara ${t.posts} katika siku ${WINDOW_DAYS} zilizopita. Mfululizo unawasaidia wasomaji kufuata hatua kwa hatua.`,
        action: { label: 'Anzisha mfululizo', page: 'MySeries', params: { topicKey: t.topic } },
      });
    }
  }

  if (ENABLED.has('unanswered_customer')) {
    for (const u of summary.unanswered || []) {
      candidates.push({
        ruleKey: 'unanswered_customer', scopeId: `conversation-${u.conversationId}`,
        title: 'Mteja anasubiri jibu',
        body: `Mazungumzo yamekaa zaidi ya saa ${UNANSWERED_HOURS} bila jibu. Jibu mapema ili usipoteze mteja.`,
        action: { label: 'Fungua kikasha', page: 'SellerInbox' },
      });
    }
  }

  const c = summary.commerce;
  if (ENABLED.has('store_profile') && c && c.products + c.services > 0 && (!c.hasStoreWhatsApp || !c.hasStoreLocation)) {
    const missing = [!c.hasStoreWhatsApp && 'namba ya WhatsApp', !c.hasStoreLocation && 'eneo la biashara'].filter(Boolean).join(' na ');
    candidates.push({
      ruleKey: 'store_profile', scopeId: 'store',
      title: 'Kamilisha wasifu wa duka lako',
      body: `Duka lako halina ${missing}. Wateja wanahitaji kujua wapi pa kukupata na jinsi ya kuwasiliana nawe.`,
      action: { label: 'Fungua mipangilio ya duka', page: 'StoreSettings' },
    });
  }

  if (ENABLED.has('product_details')) {
    for (const p of summary.productsNeedingDetails || []) {
      const what = [p.noPrice && 'bei', p.noPhoto && 'picha'].filter(Boolean).join(' na ');
      candidates.push({
        ruleKey: 'product_details', scopeId: `product-${p.id}`,
        title: `Ongeza ${what} kwa ${p.name}`,
        body: 'Bidhaa yenye bei na picha inaonekana zaidi na wateja wanaiamini zaidi.',
        action: { label: 'Hariri bidhaa', page: `EditProduct-${p.id}` },
      });
    }
  }

  if (ENABLED.has('service_price')) {
    for (const sv of summary.servicesNeedingPrice || []) {
      candidates.push({
        ruleKey: 'service_price', scopeId: `service-${sv.id}`,
        title: `Weka bei ya ${sv.title}`,
        body: 'Huduma yenye bei inaeleweka haraka, na wateja wanaiuliza kidogo.',
        action: { label: 'Fungua huduma zangu', page: 'MyServices' },
      });
    }
  }

  if (ENABLED.has('low_stock')) {
    for (const p of summary.lowStock || []) {
      candidates.push({
        ruleKey: 'low_stock', scopeId: `stock-${p.id}`,
        title: `Stoki ya ${p.name} inaisha`,
        body: `Imebaki ${p.stock}. Ongeza stoki kabla wateja hawajakosa.`,
        action: { label: 'Hariri bidhaa', page: `EditProduct-${p.id}` },
      });
    }
  }

  if (ENABLED.has('first_photo') && summary.postsTotal > 0 && summary.postsWithPhoto === 0) {
    candidates.push({
      ruleKey: 'first_photo', scopeId: 'account',
      title: 'Ongeza picha kwenye machapisho yako',
      body: 'Machapisho yenye picha yanaonekana zaidi na watu wanashirikiana nayo zaidi.',
      action: { label: 'Andika chapisho', page: 'Composer' },
    });
  }

  return candidates.find((c) => !dismissed.has(`${c.ruleKey}:${c.scopeId}`)) ?? null;
}
