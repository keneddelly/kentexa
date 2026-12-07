# Recommendations step 4b — audit (2026-12-07)

Read-only audit before any change to Wafuate, Gundua or the Jumuiya page. Required by
docs/SOCIAL_ENGAGEMENT_ROADMAP.md and CLAUDE.md (audit → findings → design → owner approval →
implementation). No code is changed by this audit.

## 1. Current suggestion surfaces

| Surface | Front end | Endpoint | Server method | Ranking today |
|---|---|---|---|---|
| Wafuate tray (Home, Gundua) | `public/components/WhoToFollow.js` | `GET /profiles/suggestions` | `getFollowSuggestions` | Contributors first, then viewer's town (text match on location), then `RANDOM()`; one card per owner |
| Gundua "Watu wa kufuata" | `pages/GunduaDiscover.js` via `WhoToFollow` | `GET /profiles/directory/people` | `peopleDirectory` | `RANDOM()` only |
| Gundua business/service/product/classified rows | `pages/GunduaDiscover.js` via `KentexaDirectory` | the `DIRECTORY` loaders | not audited in full | Unknown |
| Jumuiya "Gundua jumuiya" tab | `pages/JumuiyaHome.js` | `GET /communities` | not audited in full | Unknown — to confirm ordering before design |
| Onboarding | `Onboarding.js` | `GET /profiles/onboarding/suggestions` | `getOnboardingSuggestions` | Pinned (official + BiS) then local, activity-gated |

Filters that already hold on every follow suggestion: active, not hidden, non-empty name,
has activity (public post, live product, active classified or active service ad), not the viewer's
own profile, not already followed.

## 2. What the behaviour data can give today

- **Recorded since step 1 (live):** `VIEW` events, but only for `GET /profiles/:id` (profile
  views). No view events exist yet for products, services, classifieds, posts or jumuiya pages.
- **Recorded since step 1 (live):** `SEARCH` events, only for the profile search route.
- **Summaries (live since step 3/4a):** `behaviour_daily_summary` per person or guest per UTC
  day: view counts by kind, profile views, top 50 search terms, follows, community joins.
  No topic keys yet (spec §5 asks for them).
- **No code reads the summaries.** Suggestions do not use behaviour data yet.
- Data is accumulating now, so a rules layer can be designed against real volume.

## 3. Gaps that block the spec's ranking input §6.2 ("same topic or kind engaged most in 30 days")

1. Only profile views are recorded. The "kind" signal is therefore profile-only until the other
   detail endpoints are hooked (product, service, classified, post, jumuiya). Each hook is small
   but it is a change to those endpoints and needs its own review.
2. Topic keys are not stored. Options: derive from the viewed profile's `category` and the
   community's topic, which both exist in the data.
3. The 30-day window needs a read over summaries, which is cheap (one row per person per day).

## 4. Constraints found

- **Owner approval:** suggestions are social discovery. The roadmap says these surfaces must not be
  modified without explicit approval. This audit does not change them.
- **Transparency:** the roadmap says AI suggestions are optional, transparent and user-approved.
  Each suggestion carries a reason shown on the card, and only when the reason is true (spec §6).
- **Personalisation switch:** no settings control was found in this audit. Needs locating or
  building (spec §7). Unknown location in settings.
- **Privacy:** a person sees only their own suggestions. Admin sees aggregates only (spec §7).
  Nothing from summaries is returned to other people.
- **Performance:** ranking per viewer must stay within the current query. Today's query uses
  `RANDOM()` with `LIMIT take*4`. Adding a per-viewer interest score needs a join to the viewer's
  summary (one row) and a bounded candidate set. No N+1 queries.
- **Random tie-break:** kept, so people do not all see the same list (owner 2026-12-07).

## 5. Findings — risks to watch

- Reason text ("Kwa sababu umetazama …") is only true if the reason is computed from the same
  rows that ranked the suggestion. Keep both in one function.
- Interest signals built from the last 30 days must not expose a viewer's history to a viewed
  profile's owner. Owner sees counts only if at all, and not who viewed.
- Guests: visitor-only summaries are not used for suggestions in the first version (spec §7 says
  guests get the rules-only list).
- Jumuiya tab ordering is unknown. Must be checked before the Jumuiya design is final.

## 6. Open questions for the owner

1. Which signal first: profile views only (smallest change), or also hook product, service,
   classified and jumuiya views (larger, more signal)?
2. Where should the personalisation switch live (settings page), and is default ON acceptable?
3. Should the "kwa sababu" reason appear on Wafuate cards, Gundua cards, or both?
4. Jumuiya: should "Gundua jumuiya" be personalised, or stay a plain list?

## 7. Proposed order after design approval

1. Read path: a server method that reads the viewer's last-30-day summary and returns an interest
   profile (profile ids, kinds, follows). No change to any surface yet.
2. Rules in `getFollowSuggestions`: add an interest term after "contributor" in the ordering and
   return a `reason` field. Behind the personalisation switch, default as approved.
3. Wafuate shows the reason line. Gundua people row gets the same ranking.
4. Jumuiya discovery after its ordering is confirmed.
5. Suggestion-shown events (spec §3), so results can be measured.
