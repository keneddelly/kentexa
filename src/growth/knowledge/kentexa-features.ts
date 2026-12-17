/**
 * Curated Kentexa knowledge for Ester.
 *
 * Only owner-approved records may be used to answer product questions.
 * A feature existing in the codebase is not, by itself, proof that its
 * workflow is available or approved for user-facing guidance.
 */
export type KbApprovalStatus = 'approved' | 'needs_review';

export type KbFeature = {
  key: string;
  title: string;
  summary: string;
  approvalStatus: KbApprovalStatus;
  approvedClaims: string[];
};

export const KB_VERSION = 6;
export const KB_LAST_REVIEWED = '2026-12-17';
export const KB_APPROVAL_NOTE =
  'Version 1 claims were owner-approved on 2026-12-16; version 2 records their explicit approval state; version 3 adds documented customer-care workflows checked against current how-it-works guides; version 5 adds numbered, multilingual lessons for core social, discovery, seller, POS, inbox, notification, and live-discussion journeys; version 6 adds product publishing, seller order management, and Uza Tena reseller workflows.';

export const KB_FEATURES: KbFeature[] = [
  {
    key: 'storefront',
    title: 'Business storefront',
    summary: '',
    approvalStatus: 'approved',
    approvedClaims: ['Duka lako la mtandaoni linaonyesha bidhaa zako, huduma na mawasiliano kwa wateja.'],
  },
  {
    key: 'pos',
    title: 'POS',
    summary: '',
    approvalStatus: 'approved',
    approvedClaims: ['POS inakusaidia kurekodi mauzo, kutoa risiti na kuona stoo yako ukiwa dukani.'],
  },
  {
    key: 'resale',
    title: 'Uza Tena (resale)',
    summary: '',
    approvalStatus: 'approved',
    approvedClaims: ['Uza Tena ni sehemu ya kuuza au kununua vitu vilivyotumika kwa bei nafuu.'],
  },
  {
    key: 'service_provider',
    title: 'Service provider profile',
    summary: '',
    approvalStatus: 'approved',
    approvedClaims: ['Wasifu wa mtoa huduma unaonyesha huduma zako, eneo na mapitio ya wateja.'],
  },
  {
    key: 'communities',
    title: 'Jumuiya communities',
    summary: '',
    approvalStatus: 'approved',
    approvedClaims: ['Jumuiya ni makundi ya watu wenye maslahi yanayofanana kwenye KenteXa.'],
  },
  {
    key: 'inbox',
    title: 'Unified inbox',
    summary: '',
    approvalStatus: 'approved',
    approvedClaims: ['Inbox ni mahali pa ujumbe wako wote kutoka kwa wateja, wauzaji na KenteXa.'],
  },
  {
    key: 'live',
    title: 'Live discussions',
    summary: '',
    approvalStatus: 'approved',
    approvedClaims: ['Live ni mjadala wa moja kwa moja kwenye KenteXa, unaofungwa wenyewe mwisho wa muda.'],
  },
  {
    key: 'alerts',
    title: 'Alerts',
    summary: '',
    approvalStatus: 'approved',
    approvedClaims: ['Washa arifa ili upate taarifa za oda, ujumbe na kazi papo hapo.'],
  },
  {
    key: 'logistics',
    title: 'Logistics and delivery partnerships',
    summary: '',
    approvalStatus: 'needs_review',
    approvedClaims: [],
  },
  {
    key: 'office',
    title: 'Kentexa Office',
    summary: '',
    approvalStatus: 'needs_review',
    approvedClaims: [],
  },
  {
    key: 'moments',
    title: 'Moments',
    summary: '',
    approvalStatus: 'needs_review',
    approvedClaims: [],
  },
  {
    key: 'social_commerce',
    title: 'Social commerce and discovery',
    summary: '',
    approvalStatus: 'needs_review',
    approvedClaims: [],
  },
];

/** Keep the public answer surface limited to reviewed, owner-approved records. */
export const KB_APPROVED_FEATURES = KB_FEATURES.filter(
  (feature) => feature.approvalStatus === 'approved' && feature.approvedClaims.length > 0,
);
