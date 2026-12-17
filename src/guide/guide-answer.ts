import { KB_FEATURES, KB_VERSION } from '../growth/knowledge/kentexa-features';

/**
 * Kentexa Guide answers are deterministic and grounded only in owner-approved
 * feature claims. Each recognised feature may include a destination that is
 * registered in the frontend navigation policy.
 */

const KEYWORDS: Record<string, string[]> = {
  storefront: ['duka', 'storefront', 'shop', 'biashara yangu', 'fungua biashara'],
  pos: ['pos', 'mauzo', 'till', 'risiti', 'stoo'],
  resale: ['uza tena', 'resale', 'vitu vilivyotumika'],
  service_provider: ['huduma', 'service', 'mtoa huduma'],
  communities: ['jumuiya', 'community', 'communities', 'kikundi'],
  inbox: ['inbox', 'ujumbe', 'message', 'meseji', 'chat'],
  live: ['live', 'moja kwa moja', 'mjadala'],
  alerts: ['arifa', 'notification', 'alert', 'taarifa'],
};

// Keep destinations aligned with registered App.js/navigation destinations.
// These are in-app page identifiers, never guessed external URLs.
const FEATURE_ACTIONS: Record<string, { actionLabel: string; actionPage: string }> = {
  storefront: { actionLabel: 'Fungua biashara zangu', actionPage: 'MyBusinesses' },
  pos: { actionLabel: 'Angalia biashara zangu', actionPage: 'MyBusinesses' },
  resale: { actionLabel: 'Fungua Uza Tena', actionPage: 'UzaTena' },
  service_provider: { actionLabel: 'Angalia huduma', actionPage: 'Services' },
  communities: { actionLabel: 'Gundua Jumuiya', actionPage: 'JumuiyaHome' },
  inbox: { actionLabel: 'Fungua Inbox', actionPage: 'SellerInbox' },
  live: { actionLabel: 'Rudi mwanzo', actionPage: 'Home' },
  alerts: { actionLabel: 'Angalia arifa', actionPage: 'Activity' },
};

export const FALLBACK_SW =
  'Samahani, bado sina jibu lililothibitishwa kwa swali hili. Naweza kukuonyesha sehemu za Kentexa hapa chini, au unaweza kuwasiliana na timu ya msaada.';

export interface GuideAnswer {
  answered: boolean;
  text: string;
  featureKeys: string[];
  actionLabel?: string;
  actionPage?: string;
}

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ').trim();

/** Only approved claims are used. An action is attached only for one unambiguous feature. */
export function answerFromKnowledge(
  question: string,
  features = KB_FEATURES,
  version = KB_VERSION,
): GuideAnswer {
  if (version < 1) return { answered: false, text: FALLBACK_SW, featureKeys: [] };
  const q = normalise(question);
  const matched = features.filter((f) => f.approvedClaims.length > 0
    && (KEYWORDS[f.key] || []).some((k) => q.includes(normalise(k))));
  if (!matched.length) return { answered: false, text: FALLBACK_SW, featureKeys: [] };
  const action = matched.length === 1 ? FEATURE_ACTIONS[matched[0].key] : undefined;
  return {
    answered: true,
    text: matched.map((f) => f.approvedClaims.join(' ')).join(String.fromCharCode(10, 10)),
    featureKeys: matched.map((f) => f.key),
    ...(action || {}),
  };
}
