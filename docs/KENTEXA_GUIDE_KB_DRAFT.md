# Ester customer-care knowledge

Ester is a single conversational customer-care experience. Users ask naturally in the existing chat; there is no separate help centre, guide directory, topic picker, or extra form.

## Knowledge sources

Ester answers only from:
- Owner-approved feature claims in `src/growth/knowledge/kentexa-features.ts`.
- Current, checked product workflows documented in `docs/how-it-works/`.

## Currently covered customer-care topics

- Product discovery, product details, add-to-cart, full checkout, guest checkout, delivery choices, payment choices, and order tracking.
- Home feed posts, Jumuiya discovery and participation, service discovery, classified listings, Inbox messaging, POS sales, notifications, and Live Discussions.
- Seller product publishing, seller order management, and Uza Tena reseller onboarding, sharing, profit tracking, and payout confirmation.
- Seller onboarding and identity / business-document requirements.
- Service-provider listing and identity-verification visibility.
- Sending parcels, delivery options, waybill numbers, and tracking.
- Recipient pickup and six-digit handover-code safety.
- Applying as a delivery agent, Super Agent office, and intercity carrier.
- Approved product features: storefronts, POS, Uza Tena, service profiles, communities, Inbox, Live discussions, and alerts.

Answers are available in Swahili, English, and French for the topics with reviewed translations. A destination button is shown only when the target is a known in-app page. Some account workflows depend on identity verification, role approval, and the user's permissions.

## Intent recognition\n\nEster first checks exact reviewed lessons and live catalogue discovery. If a support question uses unfamiliar wording, an AI classifier may map it to one of the reviewed lesson keys. The classifier does not write the customer-facing answer: the answer is always retrieved from the reviewed Swahili, English, or French lesson. Low-confidence, ambiguous, or unknown questions keep the honest fallback. If AI is unavailable, exact matching and catalogue discovery continue to work.\n\n## Support behavior

1. Keep the existing persistent Ester conversation as the only user-facing help interface.
2. Answer the user's actual question directly, in the language detected from the question.
3. Give practical, numbered steps (one action per step) and explain prerequisites or approval delays when documented. Avoid long paragraph-only tutorials.
4. Add one relevant in-app action only when its destination is known.
5. Never expose admin routes or invent external URLs, prices, delivery availability, or account status.
6. If the topic is not covered or is ambiguous, ask the user what they are trying to do or state that human support is needed. Do not show a generic directory.
7. Add tests for real customer questions, ambiguous requests, multilingual answers, and safe navigation.

## Maintenance

- Verify workflow changes against the current application and docs before updating answers.
- Keep the answer catalogue and tests synchronized.
- Review translations for meaning, not literal word-for-word equivalence.
- Do not claim a feature is available to every user if it depends on account role, identity checks, or approval.
