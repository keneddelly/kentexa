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
- Detailed parcel journeys: creating a shipment, requesting doorstep pickup, tracking by waybill, recipient office collection and six-digit handover safety, agent pickup/delivery workflow, office operations, and carrier route pricing after approval.
- Approved product features: storefronts, POS, Uza Tena, service profiles, communities, Inbox, Live discussions, and alerts.

Logistics lessons are grounded in `docs/how-it-works/` guides (`mtumaji.md`, `mpokeaji.md`, `wakala.md`, `ofisi.md`, `msafirishaji.md`, `muuzaji-na-huduma.md`, and `hali-za-maombi.md`). Answers are available in Swahili, English, and French for the topics with reviewed translations. A destination button is shown only when the target is a known in-app page. Some account workflows depend on identity verification, role approval, and the user's permissions.

## Intent recognition

Ester first checks exact reviewed lessons and live catalogue discovery. If a support question uses unfamiliar wording, an AI classifier may map it to one of the reviewed lesson keys. The classifier does not write the customer-facing answer: the answer is always retrieved from the reviewed Swahili, English, or French lesson. Low-confidence, ambiguous, or unknown questions keep the honest fallback. If AI is unavailable, exact matching and catalogue discovery continue to work.

## Support behavior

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


## Current expansion: verified logistics lessons

The logistics lesson module is separate from the general resource catalogue and is connected to the same exact-match and semantic-intent flow. It covers the sender, recipient, agent, office (Super Agent), and intercity carrier journeys. The intent classifier only selects one of these reviewed lesson keys; it does not generate operational instructions.

Safety and accuracy rules:
- Never ask a user to share a handover code before the parcel and the relevant person are physically present.
- Do not claim Ester can see a parcel's live tracking status from the chat; direct the user to the Track Parcel page and waybill.
- Do not promise a pickup, route, price, or delivery time. Availability depends on what the app displays for the route.
- Agent, office, and carrier dashboards require the relevant role to be approved. Identity verification and role approval are separate steps.
- Bus, truck, and van operators apply as Carriers; motorbike and courier operators apply as Agents.


## Everyday customer questions expansion

The common-question lessons add these verified buyer/member journeys:
- Contact a seller from a product page; the conversation is tagged to the product.
- Leave a product rating and written review; a member must be signed in.
- Publish a one-off classified listing without first applying for the Seller role.
- Search and filter classified listings by title, description, location, and category.

## Intent understanding improvements

The intent catalogue now sends a plain-language description of the member's goal together with up to ten varied examples per lesson. Examples are hints, not required phrases. The classifier is instructed to read the whole request, understand the outcome, and distinguish related goals such as messaging a seller, ordering, and reviewing a product. The model still selects only a reviewed key; all teaching instructions are retrieved from the verified lesson. For non-discovery support questions, this semantic intent step now runs before exact phrase matching. Exact matching remains a fallback when the classifier is unavailable, uncertain, or finds no reviewed lesson. Live catalogue discovery still runs first.

This is a first curriculum expansion based on common tasks in Kentexa's current product journeys, not a claim that these are ranked by measured support-ticket frequency. Future lesson priorities should be refined using anonymized unanswered-question themes and reviewed by the product owner.
