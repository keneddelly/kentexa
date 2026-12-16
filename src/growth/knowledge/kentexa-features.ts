/**
 * Kentexa feature knowledge base for the Growth Representative (issue #510).
 * Drafts may mention only features listed here, and only the approved claims below.
 * Version 0 is a placeholder: the owner approves version 1 before any draft can be made.
 */
export type KbFeature = { key: string; title: string; summary: string; approvedClaims: string[] };

export const KB_VERSION = 1; // version 1 approved by the owner 2026-12-16

export const KB_FEATURES: KbFeature[] = [
  { key: 'storefront', title: 'Business storefront', summary: '', approvedClaims: ['Duka lako la mtandaoni linaonyesha bidhaa zako, huduma na mawasiliano kwa wateja.'] },
  { key: 'pos', title: 'POS', summary: '', approvedClaims: ['POS inakusaidia kurekodi mauzo, kutoa risiti na kuona stoo yako ukiwa dukani.'] },
  { key: 'resale', title: 'Uza Tena (resale)', summary: '', approvedClaims: ['Uza Tena ni sehemu ya kuuza au kununua vitu vilivyotumika kwa bei nafuu.'] },
  { key: 'service_provider', title: 'Service provider profile', summary: '', approvedClaims: ['Wasifu wa mtoa huduma unaonyesha huduma zako, eneo na mapitio ya wateja.'] },
  { key: 'communities', title: 'Jumuiya communities', summary: '', approvedClaims: ['Jumuiya ni makundi ya watu wenye maslahi yanayofanana kwenye KenteXa.'] },
  { key: 'inbox', title: 'Unified inbox', summary: '', approvedClaims: ['Inbox ni mahali pa ujumbe wako wote kutoka kwa wateja, wauzaji na KenteXa.'] },
  { key: 'live', title: 'Live discussions', summary: '', approvedClaims: ['Live ni mjadala wa moja kwa moja kwenye KenteXa, unaofungwa wenyewe mwisho wa muda.'] },
  { key: 'alerts', title: 'Alerts', summary: '', approvedClaims: ['Washa arifa ili upate taarifa za oda, ujumbe na kazi papo hapo.'] },
  { key: 'logistics', title: 'Logistics and delivery partnerships', summary: '', approvedClaims: [] },
  { key: 'office', title: 'Kentexa Office', summary: '', approvedClaims: [] },
  { key: 'moments', title: 'Moments', summary: '', approvedClaims: [] },
  { key: 'social_commerce', title: 'Social commerce and discovery', summary: '', approvedClaims: [] },
];
