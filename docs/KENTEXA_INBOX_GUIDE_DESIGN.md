# Kentexa Guide: inbox onboarding agent (design for approval)

Status: **design only. Nothing is built or sent.** Per CLAUDE.md, this moves to implementation only after the product owner approves it.
Date: 2026-12-16. Owner question: "how can the Kentexa AI agent train users on the platform through the inbox, so new users come back?"

## 1. What the audit found

- **Signup:** a new account gets one welcome email and one in-app notification ("Karibu Kentexa"). Nothing guides the user after that. An SMS welcome was removed on purpose.
- **Alerts:** in-app notifications are stored, with read state (`isRead`, `readAt`). Phone and browser alerts depend on permission. The enable flow hid the prompt silently when it failed; PR #566 fixes that and shows the Home prompt to all signed-in users.
- **Inbox:** the conversation model exists (`conversation`, `conversation_message`, participants). `conversation_message.sender_id` is nullable, so a platform sender fits without schema changes. No platform identity sends messages today.
- **Growth governance already exists:** the growth module keeps drafts for owner approval, a do-not-contact list, and a feature knowledge base (`src/growth/knowledge/kentexa-features.ts`) where only approved claims may be used. Version 0 is still empty. The guide should reuse this, not invent its own rules.
- **Communication engine:** templates and feature flags exist (`src/communication/`). Scoped reads are off by default, so new message types should be added through the engine.

## 2. Principle check (CLAUDE.md)

- **Identity:** the guide is a platform identity, "KenteXa Guide". It is not a person and must not imitate one.
- **Activity:** every step sent, opened, completed, or opted out is a structured event (`GUIDE_STEP_SENT`, `GUIDE_STEP_OPENED`, `GUIDE_STEP_COMPLETED`, `GUIDE_OPTED_OUT`). The raw events are never rewritten.
- **Advisory, not automatic:** rules decide what to send. AI does not decide who to contact.
- **Layered cost:** deterministic rules first, AI only for wording.

## 3. How it works (proposed)

**Identity and placement.** One official "KenteXa Guide" account, pinned at the top of the user's Inbox. The Guide's messages are ordinary conversation messages with a `GUIDE_STEP` type. Each message has one action button that opens the right screen (deep link).

**Triggers (rules, not AI).** Examples, each checked once per user:
- Day 0: welcome, "Add your profile photo" (opens profile).
- Day 1: "Follow 3 businesses you like" (opens discovery).
- Day 2: "Turn on alerts so you do not miss orders and messages" (opens the enable flow). This is the step that targets the problem you reported.
- Day 3: "See a live discussion" or "Open a Moment" (opens a live room or Moments).
- Later: "Start your shop or service profile" only if the user has a seller or service capability (capability-based, never forced on every user).

**Limits.** At most two Guide messages a week. No messages between 21:00 and 07:00 Dar time. A user who taps "Acha ujumbe huu" (stop these messages) is opted out at once, and that choice is kept. Users on the do-not-contact list never receive messages.

**Content.** Short, Swahili first, with English and French versions. Feature claims come only from the approved knowledge base. Every message template is approved by the owner before it can be sent, using the existing growth approval flow.

**Questions (later phase).** A question box inside the Guide thread. Answers come only from approved knowledge. If the Guide is unsure, it says so and points to support. It does not guess.

**Channels.** In-app first. A push or email nudge is used only when the user has already allowed it, and only for steps they have not completed. SMS is not used, because of the SMS budget.

## 4. Permissions and privacy

- The Guide reads only the recipient's own activity needed for the next step (for example, has a photo, follows anyone, has alerts on). It never reads messages between other users.
- Admins see aggregated numbers only, not individual conversations.
- Nothing is stored beyond what the rules need: the step sent, the outcome, and the opt-out.

## 5. Measurement (what "working" means)

- Activation: share of new users who add a photo, follow someone, turn on alerts, and see one live room or Moment within 3 days.
- Return: share of new users who come back on day 1 and day 7.
- Health: opt-out rate, complaints, and unsubscribes. If opt-outs rise, the rule set is paused.

**Baseline first.** Before anything is sent, we need a read-only count of signups, how many came back within 7 days, how many have a push token, and how many notifications were read. This needs your approval to run against the live database.

## 6. Phases

- **Phase 0 (no sends):** baseline numbers above. Owner writes knowledge base version 1 with approved claims.
- **Phase 1:** rule-based in-app steps only, 3 messages, owner approves each text. Pilot on 10% of new signups, with a 10% holdout that gets nothing, to measure whether the Guide helps.
- **Phase 2:** push and email nudges (only for allowed channels) and the question box.
- **Phase 3:** AI wording within approved claims, only if Phase 1 shows a clear effect.

## 7. Risks

- Feels like spam, which lowers trust. Mitigated by limits, opt-out, and the holdout test.
- Wrong feature claims. Mitigated by the approved knowledge base and owner approval of every template.
- Impersonating a person or a business. Not allowed: the Guide is clearly the platform.
- Push provider policy on unwanted messages. Mitigated by sending only to users who allowed alerts.
- Cost of AI. Avoided in Phase 1; AI only in Phase 3 and only for wording.

## 8. Decisions needed from the owner

1. Approve this design, or change it.
2. Approve the read-only baseline query on the live database (Phase 0).
3. Name the official account for the Guide (for example, "KenteXa Guide").
4. Write or approve knowledge base version 1 (approved claims per feature).
5. Confirm the Phase 1 pilot size (suggested 10% of new signups with a 10% holdout).
6. Confirm the message limits: two per week, quiet hours 21:00 to 07:00.
