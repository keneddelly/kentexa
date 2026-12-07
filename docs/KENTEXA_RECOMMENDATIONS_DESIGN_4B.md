# Recommendations step 4b — design (for owner approval, 2026-12-07)

Builds on docs/KENTEXA_RECOMMENDATIONS_AUDIT_4B.md. Owner answers to the audit questions:
- Signal: profile views only in the first version.
- Personalisation switch: in the settings page, default ON.
- "Kwa sababu" reason line: on Wafuate cards.
- Jumuiya list: personalised too.

Nothing is built until this design is approved.

## 1. What a person sees
- **Wafuate:** the same tray. Each card may show one short reason line, e.g. "Kwa sababu umetazama
  Kilimo Morogoro", only when that reason is true for that card. Cards with no reason show no line.
- **Gundua people row:** ordering changes as below; no reason line (owner chose Wafuate only).
- **Jumuiya list:** ordered by the viewer's interest when the switch is on; no reason line in v1.
- **Settings:** a toggle "Pendekezo binafsi" (personalised suggestions), default ON. When OFF, every
  surface uses the current rules only and no history is read.
- Guests and people with the switch off get today's ordering exactly.

## 2. Interest signal (v1)
- Source: `behaviour_daily_summary.profileViews` for the last 30 UTC days, for the viewer's
  `subjectKey` ('u:<id>') only.
- Derived interest: the profile ids viewed, and the `category` of each viewed profile (one lookup).
- For Jumuiya: the communities joined and the categories of viewed profiles are matched against
  community topics (community `topic` field to be confirmed in the audit's open item).

## 3. Ranking
Wafuate and Gundua people (`getFollowSuggestions` and `peopleDirectory`), in order:
1. Existing filters (active, public, has activity, not self, not followed). Unchanged.
2. Interest match: candidate's category matches a category the viewer viewed in 30 days (switch ON only).
3. Contributor (writes public posts). Kept from today.
4. Viewer's town. Kept from today.
5. Random tie-break. Kept, so people do not all see the same list.

Jumuiya: interest match first (switch ON only), then the current order, then random tie-break.

Candidate set stays bounded (take × 4, as today). Interest is one extra summary read per request,
not per candidate.

## 4. Reason text
Computed in the same function that ranks the card. Shown only when the matched category is in
the viewer's last 30 days. Text in Swahili, one line, example above. Never names the person who
viewed (the viewer is the only reader of their own summary).

## 5. Privacy and permissions
- Only the viewer's own summary is read. Nothing is returned to other people.
- Switch OFF: no summary read at all, not even for ordering.
- Guests: rules only, no history.
- Admin sees only aggregate counts (spec §7), nothing new in v1.

## 6. Settings and API
- New field on the user's preferences: `personalSuggestions` boolean, default true.
- `GET/PATCH` on the existing settings endpoint (location to confirm in the build step).
- Suggestion responses carry `reason` (string or null).

## 7. Tests (CI, since Jest is not available locally)
- Ranking: interest match ranks above contributor when switch ON; ignored when OFF.
- Reason is null when no matching category in 30 days; present when it matches.
- Guest request ignores history.
- Switch OFF makes no summary query.
- Wafuate shows reason line only when `reason` is set; Jumuiya shows no reason line.

## 8. Not in v1
- Product, service, classified, post and jumuiya view hooks (open for a later step).
- Topic keys (spec §5), suggestion-shown events (spec §3) — later steps.
- AI fallback (spec §5) — not needed while rules explain each suggestion.

## 9. Open item before build
- Jumuiya ordering is not confirmed in the audit. Confirm `GET /communities` ordering and whether
  communities have a topic field before the Jumuiya part is built.

## 10. Rollout
Each part is a separate branch and goes live only after owner approval:
1. Read path + settings switch (no visible change).
2. Wafuate and Gundua ranking + reason line.
3. Jumuiya ranking.
