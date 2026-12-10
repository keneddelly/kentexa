/**
 * Kentexa feature knowledge base for the Growth Representative (issue #510).
 * Drafts may mention only features listed here, and only the approved claims below.
 * Version 0 is a placeholder: the owner approves version 1 before any draft can be made.
 */
export type KbFeature = { key: string; title: string; summary: string; approvedClaims: string[] };

export const KB_VERSION = 0;

export const KB_FEATURES: KbFeature[] = [
  { key: 'storefront', title: 'Business storefront', summary: '', approvedClaims: [] },
  { key: 'pos', title: 'POS', summary: '', approvedClaims: [] },
  { key: 'resale', title: 'Uza Tena (resale)', summary: '', approvedClaims: [] },
  { key: 'service_provider', title: 'Service provider profile', summary: '', approvedClaims: [] },
  { key: 'communities', title: 'Jumuiya communities', summary: '', approvedClaims: [] },
  { key: 'inbox', title: 'Unified inbox', summary: '', approvedClaims: [] },
  { key: 'logistics', title: 'Logistics and delivery partnerships', summary: '', approvedClaims: [] },
  { key: 'office', title: 'Kentexa Office', summary: '', approvedClaims: [] },
  { key: 'moments', title: 'Moments', summary: '', approvedClaims: [] },
  { key: 'social_commerce', title: 'Social commerce and discovery', summary: '', approvedClaims: [] },
];
