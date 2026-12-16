import { KB_FEATURES, KB_VERSION } from '../growth/knowledge/kentexa-features';

/**
 * Kentexa Guide answers (design: docs/KENTEXA_INBOX_GUIDE_DESIGN.md). The guide only ever says what the owner
 * has approved in the feature knowledge base. Until knowledge base version 1 is approved, every question
 * gets the honest fallback, so nothing unapproved reaches a user.
 */

// Words users actually type, Swahili first, mapped to a knowledge base feature key.
const KEYWORDS: Record<string, string[]> = {
  storefront: ['duka', 'storefront', 'shop', 'biashara yangu'],
  pos: ['pos', 'mauzo', 'till', 'risiti'],
  resale: ['uza tena', 'resale', 'uza'],
  service_provider: ['huduma', 'service', 'mtoa huduma'],
  communities: ['jumuiya', 'community', 'communities'],
  inbox: ['inbox', 'ujumbe', 'message', 'meseji'],
  live: ['live', 'moja kwa moja'],
  alerts: ['arifa', 'notification', 'alert'],
};

export const FALLBACK_SW =
  'Samahani, bado sina jibu lililothibitishwa kwa swali hili. Tafadhali tumia msaada wa KenteXa kupata jibu.';

export interface GuideAnswer {
  answered: boolean;
  text: string;
  featureKeys: string[];
}

const normalise = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Only approved claims are used. A feature with no approved claim is never mentioned. */
export function answerFromKnowledge(
  question: string,
  features = KB_FEATURES,
  version = KB_VERSION,
): GuideAnswer {
  if (version < 1) return { answered: false, text: FALLBACK_SW, featureKeys: [] };
  const q = normalise(question);
  const matched = features.filter((f) => f.approvedClaims.length > 0
    && (KEYWORDS[f.key] || []).some((k) => q.includes(k)));
  if (!matched.length) return { answered: false, text: FALLBACK_SW, featureKeys: [] };
  return {
    answered: true,
    text: matched.map((f) => f.approvedClaims.join(' ')).join('\n\n'),
    featureKeys: matched.map((f) => f.key),
  };
}
