# Kentexa Suggestions Engine — design for approval

Status: **proposal, not approved.** No code changes until the product owner approves the design.
Scope: suggestions across every Kentexa feature (Moments, products, services, classifieds, communities and topics, Series, store and profile, orders and messages, logistics roles).

## 1. Principle
A suggestion helps the person act on their own identity. It never blocks, never publishes, never changes data by itself, and it can always be dismissed. This follows CLAUDE.md: identity-first, role/capability-based, and Layer 1–3 rules before any AI.

## 2. Audit (what already exists)
- `src/activity/` — `activity_events` model and service: the activity event record this engine reads from. Reuse it; do not add a second log.
- `src/admin-intelligence/`, `src/location-intelligence/` — existing intelligence modules; the engine is a new, separate module for member-facing suggestions.
- `src/feed/post-suggest.service.ts` — composer "Pendekeza": one wording or format suggestion, on tap. Stays as it is.
- `src/feed/cvs.service.ts` — related posts by community, topic and words. Shows existing content only; it does not suggest creating or joining a community.
- `src/feed/series-rules.ts` and `series.service.ts` — Series rules already exist; reuse for Series suggestions.
- Gap: nothing turns a person's own activity into a next step ("create this community", "add a price", "answer this customer").

## 3. Design
**Engine:** `src/suggestions/` (new module).
- **Inputs:** the person's own `activity_events` (for example post created, topic used, product without price, unanswered message). Read-only.
- **Rules:** a catalogue of small, deterministic rules. Each rule has: trigger events, condition, the suggestion text (Swahili first), one action link, a role/capability gate, a frequency cap, and an expiry.
- **Output:** at most one suggestion per screen view, ranked by rule priority. Returned by `GET /suggestions/me?surface=<name>`.
- **Dismissal:** stored in `suggestion_dismissals` (userId, ruleKey, scopeId, dismissedAt). A dismissed rule for that scope stays quiet for 30 days.
- **Events:** `SUGGESTION_SHOWN`, `SUGGESTION_ACCEPTED`, `SUGGESTION_DISMISSED` written to `activity_events`, so the effect can be measured.
- **Privacy:** only the person's own events. No cross-user profiling. No use of other people's private messages.
- **Failure:** if the engine errors, the screen loads without a suggestion. Nothing blocks.

## 4. Rule catalogue (phase by phase)
**Phase 1 — Moments and communities (highest value, lowest risk)**
| Rule | Trigger | Suggestion | Action |
|---|---|---|---|
| Topic community | 2+ posts on one topic in 30 days, no community for it | "Unaandika kuhusu {topic} mara kwa mara. Unda jumuiya ya {topic}?" | Create community, prefilled |
| Join existing | Same as above, but a community exists | "Jiunge na jumuiya ya {topic}" | Open community |
| Series | 3+ posts on one theme | "Panga machapisho haya kama mfululizo" | Series builder |
| First post | First Moment published | "Ongeza picha ili wafuasi wakuone" | Composer |

**Phase 2 — Store, profile and commerce (roles: seller, business, service provider)**
| Rule | Suggestion |
|---|---|
| Store has no location or WhatsApp | "Ongeza eneo na WhatsApp ili wateja wakufikie" |
| Product without price or photo | "Ongeza bei na picha" |
| Service without price | "Weka bei ya huduma" |
| Customer message unanswered for 4 hours | "Mteja anasubiri jibu" (Inbox) |
| Low stock on a product | "Stoki inaisha" |

**Phase 3 — Logistics roles (Super Agent, transporter)**
Only for roles that hold the capability. Example: "Una mzigo wa kukusanya leo" (from assigned shipments only; respects existing permissions).

**Phase 4 — AI wording (optional, cost-limited)**
Better wording for suggestions through the existing AI layer (`src/ai/`). Only when a phase 1–3 rule has fired. Not on every keystroke.

## 5. Guardrails
- At most one suggestion per screen, one per rule per scope per 30 days.
- Every suggestion can be dismissed; dismissals are respected.
- A suggestion never publishes, sends, or changes data. Its action link opens the normal flow.
- Protected surfaces (Home feed, composer, Moments) need the owner's explicit design approval before phase 1 ships.
- Each rule is behind a feature flag, so it can be turned off without a deploy.

## 6. Open questions for the owner
1. Approve phase 1 as scoped above?
2. Where should suggestions appear first: after publishing a Moment, or in the My Workspace hub only?
3. Community suggestion threshold: 2 posts (faster, noisier) or 3 posts (quieter)?
4. Should the Home feed show a suggestion at all in phase 1, or only the Workspace hub?
