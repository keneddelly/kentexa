# Kentexa Guide knowledge catalogue

**Current catalogue version:** 2  
**Last reviewed:** 2026-12-17  
**Approval basis:** The eight claims below were owner-approved on 2026-12-16. Version 2 makes that approval state explicit in code.

Ester may answer a feature question only when its catalogue record has
`approvalStatus: 'approved'` and contains at least one owner-approved claim.
A feature being present in the application or repository does not, by itself,
authorize Ester to describe it as available, explain its workflow, or promise
that it works for every account or role.

## Approved user-facing claims

| Feature key | Approved Swahili claim |
|---|---|
| storefront | Duka lako la mtandaoni linaonyesha bidhaa zako, huduma na mawasiliano kwa wateja. |
| pos | POS inakusaidia kurekodi mauzo, kutoa risiti na kuona stoo yako ukiwa dukani. |
| resale | Uza Tena ni sehemu ya kuuza au kununua vitu vilivyotumika kwa bei nafuu. |
| service_provider | Wasifu wa mtoa huduma unaonyesha huduma zako, eneo na mapitio ya wateja. |
| communities | Jumuiya ni makundi ya watu wenye maslahi yanayofanana kwenye KenteXa. |
| inbox | Inbox ni mahali pa ujumbe wako wote kutoka kwa wateja, wauzaji na KenteXa. |
| live | Live ni mjadala wa moja kwa moja kwenye KenteXa, unaofungwa wenyewe mwisho wa muda. |
| alerts | Washa arifa ili upate taarifa za oda, ujumbe na kazi papo hapo. |

## Topics requiring product verification and owner approval

These records are intentionally excluded from Ester's answerable catalogue:

- Logistics and delivery partnerships
- Kentexa Office
- Moments
- Social commerce and discovery

Do not add claims for these topics until the relevant current workflows, access rules,
and user-facing behavior have been checked against implementation and tests, then
the product owner has approved the wording.

## Content governance

1. Keep one authoritative record per feature in `src/growth/knowledge/kentexa-features.ts`.
2. Record a feature as `needs_review` until its claims are explicitly approved.
3. Never infer production readiness from a route, component, database entity, or roadmap entry alone.
4. Verify every action destination against the frontend navigation registry and the user's applicable role.
5. Test representative Swahili, English, and ambiguous questions, including questions outside the catalogue.
6. Increment `KB_VERSION` whenever answerable knowledge or approval state changes; update this document in the same change.
7. Preserve an honest fallback when no approved answer or safe destination exists.

## Next catalogue expansion

The next review should verify, in order, Home Feed and social interactions; Search and discovery;
Jumuiya; business profiles and storefronts; products, classifieds and services; POS and Uza Tena;
then Inbox and communication. Logistics and operational workflows should be documented in a
separate role-aware pass.

This catalogue is intentionally selective. More content is not better unless it is accurate,
current, attributable, and safe to present to the user.
