# Kentexa Recommendations — behaviour tracking spec (draft for owner approval)

Status: DRAFT. Nothing is built yet. Owner decisions on 2026-12-07:
- Guests (not logged in) are tracked too.
- Raw view and search events are kept 90 days; daily summaries are kept longer.
- People can turn personalised suggestions off.

## 1. Goal
Recommendations on Wafuate, Gundua and the Jumuiya page that learn from how people use
Kentexa: which profiles, topics, products, services and jumuiya they look at, search for,
follow and join. The identity stays the thread: every suggestion leads to a business or
person identity (CLAUDE.md §15).

## 2. What is recorded today (audit, 2026-12-07)
- Every successful POST, PATCH, PUT and DELETE is recorded as an `ACTION` activity event
  by a global interceptor (src/activity/action-recorder.interceptor.ts).
- Typed events exist for some actions (MOMENT_LIKED, TOPICS_FOLLOWED, COMMUNITY_JOINED,
  RESALE_OFFER_SAVED, COMPOSER_OPENED).
- Missing: page views (GET), searches, what was shown on screen, time spent.

## 3. New signals
| Signal | Event | Recorded by | Stored |
|---|---|---|---|
| Profile, product, service, classified, post, jumuiya page opened | `VIEW` (target type + id) | Server, on the GET of the page's detail endpoint | Raw, 90 days |
| Search made | `SEARCH` (query text, kind filter, result count) | Server, on the search endpoints | Raw, 90 days |
| Suggestion shown | `SUGGESTION_SHOWN` (surface, target id, rank) | Client sends one batch per visit | Raw, 90 days |
| Suggestion acted on | Existing follow / join / save actions, tagged with the surface they came from | Server, via a `surface` header | Raw, 90 days |

No free-text personal data is stored. Search text is stored as typed, but only for 90 days
and never attached to a name or phone number in the summary.

## 4. Who the events belong to
- Logged-in person: `actorId` = user id, plus the commerce profile they acted as, if any.
- Guest: `actorId` = null, `visitorId` = a random id kept in the browser (no personal
  data). Guest activity is merged into the account if the person signs in on the same
  device.

## 5. Summaries (kept longer than raw events)
A nightly job writes one row per person (or guest) per day:
- profile ids viewed and how many times, followed profiles, joined jumuiya;
- topic keys engaged with (from viewed posts and followed topics);
- kinds viewed (people, business, service, product, classified, jumuiya);
- search terms (counts only, after 90 days the raw text is dropped).
Summaries feed deterministic rules first (Layer 2/3 in CLAUDE.md). AI is used only if a
rule cannot explain a suggestion.

## 6. Suggestions
Ranking inputs, in order:
1. Not already followed, not own profile, active and public (existing filters).
2. Same topic or kind the person engaged with most in the last 30 days.
3. Contributor (writes public posts) — keeps today's rule.
4. Viewer's town when known.
5. Random tie-break, so people do not all see the same list.
Each suggestion carries a short reason shown on the card, for example "Kwa sababu umetazama
Kilimo Morogoro" — shown only when the reason is true.

## 7. Permissions and privacy
- A person sees only their own summary and suggestions. Admins see aggregated counts only.
- Personalisation switch in settings: when off, suggestions fall back to the rules in §6
  points 3–5 with no view history used.
- Guests get suggestions from the same rules, with no history.
- Recorded data is never sold or shared outside Kentexa.

## 8. Analytics and audit
- Raw events are immutable (CLAUDE.md, immutable activity record).
- Summaries are recomputable from raw events inside the 90-day window.
- Every suggestion shown is itself an event, so we can measure whether it helped.

## 9. The twelve questions (CLAUDE.md, before building a major feature)
1. Events generated: VIEW, SEARCH, SUGGESTION_SHOWN, and tagged follow/join/save actions.
2. Owner of the activity: the person (or guest visitor id).
3. Identity connected: the business, person, product, service or jumuiya viewed.
4. Visible to the user: yes, as "kwa sababu" reasons and the personalisation switch.
5. Feeds analytics: yes, summaries and suggestion results.
6. AI understands it: only as a fallback (§5).
7. Trust and reputation: no direct effect; views do not change any reputation score.
8. Commerce: indirect, through better suggestions to products and services.
9. Logistics: none.
10. Audit trail: yes, raw events are immutable.
11. Permissions: §7.
12. Correlation with prior activity: yes, via the daily summary.

## 10. Build order (after approval)
1. Server `VIEW` and `SEARCH` events with the 90-day retention job.
2. Guest visitor id in the browser and merge on sign-in.
3. Nightly summary job.
4. Rules-based suggestions on Wafuate, then Gundua, then the Jumuiya page.
5. Personalisation switch in settings.
6. Suggestion-shown and acted-on tracking, then a short admin report.

Each step is a separate branch and needs owner approval to go live.
