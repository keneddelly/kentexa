# POS outlet and location-aware inventory rollout

Status: implementation and release-control record for stacked POS PRs #697 and #692. Gates A–F are implemented and exact-head CI has passed. Location-managed stock activation and production migration remain controlled rollout actions; no production migration, deployment, or cohort activation has been performed.

## Current production-compatible inventory contract

- `Product.stock` is the shared, authoritative quantity used by marketplace availability, online checkout, POS, manual sales, and stock management.
- `ProductsService.decreaseStock()` delegates to `InventoryService.adjustStock()`.
- `InventoryService.adjustStock()` locks the Product row, changes `Product.stock`, and writes an `InventoryMovement` in the same transaction. POS multi-line sales pass the existing transaction manager.
- Location tables and nullable movement location columns are additive scaffolding only. No location balances are backfilled and no existing movement is assigned to a physical location.

## Audit finding: online order atomicity is not yet sufficient for location routing

In `OrdersService.create()`, the order is saved before `ProductsService.decreaseStock()` is called. The stock change then runs through its own inventory transaction. These operations are not one database transaction in the inspected flow. Checkout also creates orders item-by-item and has documented partial-completion behavior.

Therefore a location-aware online fulfilment deduction must NOT be added as a simple extra call to the current order path. Doing so could leave an order without a corresponding location deduction (or vice versa) when one operation fails. The online order lifecycle must first be refactored or wrapped in a safe, idempotent reservation/commit design that preserves the existing payment, checkout, cancellation, and retry semantics.

## Further audit: cancellation and retry boundaries

- Buyer cancellation is currently limited to `PENDING_PAYMENT` orders. It saves the cancelled order first, then attempts to restore stock in a separate call. Restoration errors are logged and do not roll the cancellation back.
- Admin cancellation updates the order and related logistics records in its transaction, then restores Product stock afterwards, outside that transaction. The stock restoration is best-effort.
- Both inspected cancellation paths restore through `ProductsService.decreaseStock(productId, -quantity, ...)`. Neither path currently records or selects a physical stock location.
- The checkout replay guard uses a process-local in-memory map with a 15-minute expiry. It protects retries handled by the same running process, but it is not a durable database idempotency record and cannot alone protect across process restarts or multiple application instances.
- The single-order creation path saves the order before stock deduction. The manual seller order path also saves its order before calling the shared stock mutation service. These are existing global-stock behaviours and must not be changed incidentally by the outlet foundation.
- The checkout preflight checks the requested cart quantities before creating orders, but this check is not itself a durable reservation. Concurrent checkouts can change stock after preflight; the inventory mutation path remains the final stock authority.

These findings mean Gate D needs a durable order-to-stock reservation/deduction identity and an explicit compensation policy. A location-aware cancellation must reverse the original recorded location movement exactly once; it must not infer the location from a current default or merely add quantity to Product.stock. Any future durable idempotency mechanism must also account for the existing partial-checkout contract and payment lifecycle rather than converting the whole cart into an all-or-nothing transaction without compatibility review.

## Checkout idempotency audit: exact current contract

The checkout DTO exposes an optional `checkoutKey` (maximum 64 characters). `OrdersService.createCheckout()` scopes it in memory as `userId:checkoutKey`, stores the in-flight/result promise in a process-local `Map`, and expires it after 15 minutes. A failed promise removes the entry. `runCheckout()` destructures `checkoutKey` and does not persist it. It also does not calculate or compare a canonical request-payload hash.

Consequences:
- A retry handled by the same process while the map entry exists reuses the same promise.
- A retry after process restart, on another application instance, or after the 15-minute expiry can create another set of orders.
- Reusing a key with a different payload while the in-memory entry exists returns the first promise without detecting the payload conflict.
- Because the key is optional, callers that omit it have no checkout replay protection.
- The checkout method preflights the cart, then creates each line independently. Earlier successful orders remain if a later line fails; the seller notice path still runs for those successful orders before the failure is returned.

The existing `Order.offlineRequestKey` and `offlineRequestPayloadHash` are specifically documented as walk-in/offline registration retry identity. They are not a safe substitute for marketplace checkout identity and must not be repurposed or overloaded.

### Existing order identity and transaction boundary verified in source

The `Order` entity already has `offlineRequestKey` (UUID), `offlineRequestPayloadHash`, and `offlineReceiptSnapshot`. Migration `1788282000000-AddWalkInRequestIdempotency` creates a partial unique index on `offlineRequestKey`. Its entity comments and migration purpose bind these fields to walk-in/offline registration. Marketplace checkout must use a separate identity table rather than sharing this namespace or broadening its semantics.

The marketplace `CreateCheckoutDto` permits 1–20 lines and has an optional string `checkoutKey` (maximum 64 characters). Each line contains productId, quantity, and optional resaleOfferId/resaleSource. Shared order inputs are inherited from `CreateOrderDto`; the checkout DTO also carries districtId, wardId, and optional Lipa Namba proof records (sellerId, proofId, reference). This is the input surface the canonical hash must deliberately normalize and validate.

The inspected `OrdersService.create()` currently:
- Loads and validates Product availability/quantity before creating the order.
- Resolves brand snapshot, resale pricing, delivery/payment pricing, and commission before order persistence.
- Saves the Order and then updates its tracking number in a separate repository call.
- Records the order-created activity event.
- Calls `ProductsService.decreaseStock()` after the Order has already been persisted; that stock mutation is a separate inventory transaction.
- Creates invoice/payout/notification/SMS and delivery-related follow-up work after the stock call, with several explicitly best-effort error handlers.

This means a future per-line transaction must include order insertion, tracking number assignment (or a deterministic ID-derived value set before commit), inventory movement, Product stock decrement, and allocation row. It must not accidentally move external effects into the transaction. Activity event delivery also needs review: if it writes to the same database it should be dispatched after commit or through an outbox, not emitted before a transaction that might roll back.

The line idempotency design must account for resale offer validation and price calculation being re-run on retry. A durable line already committed must return its persisted Order result and must not re-price or deduct stock again. An uncommitted/failed line can be retried only under the same request payload hash and an explicit, safe line-state transition.

### Required durable checkout identity design (not implemented)

Before changing marketplace order writes:
1. Add a dedicated durable checkout-request record, uniquely scoped by authenticated buyer and checkout key. Store a canonical payload hash and lifecycle state; never trust a client-supplied hash.
2. Canonicalize all order-affecting inputs, including ordered cart lines (product, quantity, resale offer/source), shared delivery/payment choices, place identifiers, and the payment-proof references that affect created orders. Exclude volatile transport metadata. A same-key/different-hash request must return a conflict, not the previous result.
3. Persist one result per cart line (pending/created/failed with order reference and safe error classification) so a retry resumes or returns the exact partial outcome. Do not wrap the entire cart in one transaction or erase already-created lines: preserve the current item-by-item partial-completion contract.
4. For each line, atomically commit its order row, stock decrement, inventory movement, and stock-allocation row using the same TypeORM transaction manager and Product row lock. Any failed line transaction must leave none of those four records committed.
5. Dispatch invoices, payouts, notifications, seller notices, SMS, parcel/shipment activation, and other external effects only after the line transaction commits. Their retry/idempotency rules must be separately preserved; they must not be executed inside a transaction that can roll back.
6. Cancellation must lock the order and allocation and atomically reverse the recorded deduction once. Preserve the existing buyer/admin payment and logistics guards. A cancellation replay must not restore stock twice.
7. Keep the legacy shared-stock mode for products without explicit, verified workspace/location activation. Do not derive a stock location from the seller or an outlet default.

Required integration tests include two application-level retries with the same key across service instances, same key with changed payload, key omitted, expiry/restart simulation, partial checkout resume after one line commits, concurrent final-unit requests, and concurrent cancellation replay. These tests must run against isolated PostgreSQL, not mocks alone.

## Gate B implementation: prepared location bootstrap and reconciliation

The Gate B branch adds migration `1800006000000-AddPosLocationBootstrap` and two workspace-scoped operations:

- `POST /sales/pos/stock/location/bootstrap`: an inventory manager selects one product and one active stock location. The server verifies the product's seller and exact `workspaceId`, then verifies the location and outlet belong to that same workspace. It snapshots the current `Product.stock` into one `pos_stock_balance` row, creates a `prepared` product configuration, and writes a durable bootstrap audit event.
- `POST /sales/pos/stock/location/reconcile`: records a read-only comparison of `Product.stock` with the sum of location balances. A mismatch is recorded and returned; it is never silently repaired.

Both operations require a UUID `operationKey` and are idempotent for the same product/operation. A different payload under a reused key conflicts. Products with NULL workspace ownership, products belonging to another seller/workspace, inactive locations, cross-workspace outlets, existing unconfigured balances, and duplicate bootstrap attempts fail closed.

**Important rollout boundary:** bootstrap creates only a `prepared` configuration. It does not activate location-managed stock and no current POS sale, online order, cancellation, receive, or count path reads this configuration as authoritative. This prevents the new location snapshot from silently diverging from the still-active shared `Product.stock` path. Activation remains blocked until the transactional location-aware operations in Gates C and E are complete and reconciled.

The migration is additive and preserves non-reversible audit history. Its startup bound is raised to `1800006000000` in the code branch; the live Render variable is not changed here and must be reviewed separately before any rollout.

## Gate C1 implementation: transactional location receiving

The Gate C1 branch adds `POST /sales/pos/stock/location/receive`, separate from the legacy global-stock receipt endpoint. It requires an inventory-management permission, the authenticated workspace, a selected active location, a UUID operation key, and products already explicitly activated as location-managed. Prepared products are rejected and continue using the legacy stock flow.

For each receipt, the service locks an idempotency key and then locks the product rows in ascending product-ID order. It verifies seller/workspace ownership, active outlet/location membership, supplier ownership, and an existing location balance. In one PostgreSQL transaction it writes the receipt header and line items, increases both the compatibility `Product.stock` total and the selected location balance, updates cost price, and inserts the corresponding purchase inventory movements. Any failed line rolls back the entire multi-product receipt.

A canonical SHA-256 payload hash prevents reuse of the same operation key with changed receipt details. Concurrent retries serialize through a transaction-scoped advisory lock and return the original receipt without applying stock twice. Location receipt amounts are included in the existing supplier-debt calculation.

The feature is intentionally gated on `pos_product_stock_configuration.status = 'active'`. Gate B only prepares configuration; it does not activate products. No existing global receiving, counting, marketplace checkout, or POS sale behaviour is changed by this gate. Activation is deferred until location-aware sale and online order flows are complete.

## Gate C2/C3 implementation: location counts and transfers

The Gate C2/C3 branch adds inventory-manager endpoints:

- `POST /sales/pos/stock/location/count`: submits a physical count for one active location and one or more products. The service records previous quantity, counted quantity, exact delta, and the associated adjustment movement (no movement is fabricated when the count is unchanged). It updates the selected location balance and compatibility `Product.stock` by the same delta.
- `POST /sales/pos/stock/location/transfer`: moves a positive quantity between two distinct active locations in the same workspace. It writes a durable transfer record and paired negative/positive adjustment movements. The compatibility `Product.stock` total is unchanged.

Both operations require a UUID operation key, use a canonical payload hash, serialize retries with transaction-scoped advisory locks, and run under PostgreSQL transactions. Product/location balances are locked in deterministic order. A changed payload under a reused key conflicts. Counts and transfers reject insufficient stock, missing balances, inactive/cross-workspace locations, unactivated products, and any pre-existing mismatch between `Product.stock` and the sum of location balances. They never silently repair drift.

Count/transfer ledgers and their movement references are additive and non-reversible. Product activation remains deferred to Gate F; the new operations are inaccessible for products whose configuration is only `prepared`. Legacy shared-stock operations remain unchanged.

## Gate D implementation: online fulfilment location and order allocation

Gate D adds an explicit `onlineFulfilmentLocationId` to each POS product stock configuration. An inventory manager can set this while the product remains `prepared` using `POST /sales/pos/stock/location/online-fulfilment`. The selected location must be active, belong to the same workspace, have a balance for the product, and reconcile with the compatibility Product.stock total. This setting does not activate the product.

Marketplace order creation now commits the order row, tracking number, stock movement, and `pos_stock_allocation` in one database transaction for both checkout lines and single-order creation. Products without a configuration, or still `prepared`, retain the legacy shared-stock path. An `active` configuration must have a selected online fulfilment location; checkout deducts from that exact location and the compatibility Product.stock total in the same transaction, recording a `location_managed` allocation. A suspended configuration fails closed rather than silently falling back.

Existing buyer/admin cancellation reversals already use the immutable allocation and restore location-managed stock to the exact original location. The same transaction marks the allocation reversed and writes the reversal movement. A cancellation retry cannot restore stock twice.

**Gate E/F completion and rollout boundary:** seller-created manual orders and POS till sales now have explicit location-aware allocation paths. Gate F includes the guarded backend activation endpoint, immutable activation audit, operator workflow, fresh reconciliation checks, and blockers for legacy open orders and pending returns. Product activation remains an explicit operator action and no product cohort has been activated by this work.

## Durable stock-allocation runtime contract implemented; rollout remains gated

The foundation branch adds `pos_stock_allocation` as a durable order/product stock ledger. PR #692 wires the runtime lifecycle: online checkout commits each order, its shared or location-managed deduction movement, and allocation in one transaction; cancellation reverses the recorded source once; location-managed POS sale items retain exact deduction and reversal references. Database constraints protect allocation identity and movement references. No historical rows are backfilled.

The following invariants are now implemented in the PR stack and remain mandatory during final integrated review and controlled rollout:

1. Each stock-affecting order gets one durable allocation identity scoped to the order and product. Enforce a database unique constraint for the order/product allocation key; a process-local cache is not the idempotency authority.
2. The allocation records quantity, stock mode (legacy shared or location-managed), the exact stock location when applicable, the originating deduction movement, and its lifecycle state. The recorded location is immutable after the first successful deduction.
3. Order creation, allocation creation, stock decrement, and inventory movement insertion commit in one database transaction. The Product row lock remains the compatibility serialization point during the phased rollout. For location-managed stock, lock the Product and the relevant balance row in a consistent order.
4. A repeated create request that resolves to the same durable idempotency key returns the original order/allocation outcome. A conflicting payload under the same key is rejected; it must not silently create another order or change the original quantity.
5. Cancellation locks the order and allocation. If the allocation is still active, the same transaction marks the order cancelled, applies the compensating stock movement to the exact original stock source, and marks the allocation reversed. A repeated cancellation sees the reversed state and performs no second restoration.
6. If a stock reversal cannot be applied, the cancellation transaction must not claim that stock was restored. The design must either keep cancellation and reversal atomic or persist a clearly visible reversal-pending state with a durable retry/operations queue. A swallowed exception with no durable recovery state is not acceptable.
7. Existing admin restrictions remain: paid online orders require refund handling first; orders already in custody, transit, delivered, or completed retain current logistics/payment protections. The allocation contract does not authorize bypassing those guards.
8. Keep non-stock side effects (notifications, invoices, SMS, seller notices, parcel creation) outside the core database transaction or dispatch them through an outbox after commit. Do not send them before the order/allocation transaction is durable.
9. Checkout remains item-by-item unless a separately reviewed product decision changes that contract. Each item has its own durable outcome. The durable checkout request key must not turn an existing partial checkout into an accidental all-or-nothing cart transaction.
10. Legacy products and orders without a provable workspace/location continue using the global Product.stock path. No location or workspace is inferred from seller identity, current default outlet, or historical movement proximity.

### Required invariants

- At most one active stock allocation exists for a given order/product allocation key.
- A stock deduction is committed if and only if its allocation and movement are committed.
- A stock reversal is applied at most once and refers to the original deduction.
- For activated location-managed products, the sum of location balances equals the compatibility Product.stock total after each committed operation.
- For products not explicitly activated, no location balance is read or written by the legacy path.
- A failed transaction leaves no partial order/allocation/movement state.

### Minimum tests before enabling the contract

- Two concurrent orders competing for the final unit: only one allocation succeeds.
- Duplicate create request with the same key and same payload: one order and one deduction.
- Same key with a different product or quantity: conflict, no second mutation.
- Crash/failure between order construction and commit: no partial persisted order/allocation/deduction.
- Two concurrent cancellation requests: exactly one stock reversal.
- Cancellation reversal failure: no falsely completed reversal; durable recovery state is observable.
- Admin cancellation replay: no duplicate restoration or duplicate logistics cancellation.
- Checkout with an early successful item and a later failing item: existing partial-completion behaviour remains explicit and tested.
- Paid online order cancellation guard and payment/refund flows remain unchanged.
- Location-managed cancellation restores to the original location even if the configured online fulfilment location later changes.
- PostgreSQL integration tests cover row locks, unique constraints, rollback, and simultaneous requests; mocks alone are insufficient.

## Required stock policy before activation

1. Keep `Product.stock` as the compatibility total and marketplace availability value during phased rollout.
2. A product is location-managed only after an explicit, audited activation/reconciliation for its exact non-null `workspaceId`. Never infer workspace ownership from seller ID.
3. POS sales must identify an active stock location within the caller's authorized workspace. The server verifies product workspace, outlet workspace, and location-to-outlet membership; client-supplied IDs are selectors, not authority.
4. Online orders must use an explicitly configured online-fulfilment location for that product/workspace. No arbitrary default outlet selection. If there is no valid configuration, retain the legacy shared-stock path until the product is activated.
5. Every sale/order deduction must update the location balance and compatibility total in the same database transaction, with a Product row lock and idempotent order/sale reference.
6. Transfers change source and destination location balances by equal and opposite quantities; they do not change `Product.stock`. Lock both balances in deterministic order, reject insufficient source quantity, and persist a durable transfer record plus paired movement rows.
7. Receiving and stock counts must be location-scoped and transactional, with an audit record. Count adjustments must not silently overwrite a mismatch between the sum of location balances and `Product.stock`.
8. Offline POS sales that exceed the recorded quantity need an explicit exception/negative-stock policy. The current global `floorAtZero` behavior cannot simply be copied into a non-negative per-location balance.
9. Cancellation/restoration must reverse the original location deduction at its original location, exactly once. Do not restore to whichever location happens to be the current default.
10. Products with `workspaceId IS NULL`, historical records, and products outside the activation cohort remain on the existing global stock path. No automatic legacy assignment or historical backfill.

## Implementation gates

- Gate A: outlet/location/balance/allocation schema and migration tests (implemented in PR #697; runtime allocation wiring is completed in PR #692).
- Gate B: explicit product/workspace location configuration and an auditable bootstrap/reconciliation operation; fail closed on mismatches.
- Gate C: transactional location receiving, counting, and transfer ledger with real-PostgreSQL concurrency tests.
- Gate D: implemented in PR #692 — durable checkout request/line identity, payload-conflict detection, per-line atomic order/stock/allocation commit, and exact one-time cancellation reversal. Payment and partial-checkout behavior remain separately covered by the checkout tests.
- Gate E: implemented in PR #692 — location-aware POS sale deductions, immutable per-item movement references, offline queue sync, and original-location void safeguards, with unit and real-PostgreSQL coverage.
- Gate F: guarded backend activation endpoint, immutable activation audit, operator UI, fresh reconciliation checks, and legacy order/return blockers are implemented in PR #692. Exact-head integrated CI has passed; remaining release work is external review/approval, controlled cohort rollout, and post-activation monitoring.

## Explicit non-goals for this PR

- No production migration, deployment, or activation of a workspace cohort from this PR stack.
- No backfill or splitting of existing `Product.stock`.
- Existing legacy products and unactivated workspaces remain on the shared-stock compatibility path.
- No automatic outlet creation for legacy sellers.


## Operator workflows and activation safety

The POS stock drawer exposes a location overview plus separate location receiving, physical count, and transfer workflows. Location receiving, counting, and transfers require an active location-managed product; each operation sends a fresh UUID operation key. Receiving accepts an existing workspace supplier identity, counts require a reason, and transfers require distinct active source and destination locations. Legacy shared-stock receiving/counting remain available for products that have not been activated.

Activation is blocked while an order for the product remains non-terminal without a location-managed stock allocation, because later cancellation could restore shared stock. It is also blocked while a return for the product is awaiting physical inspection without a location-managed allocation, because a later restock could mutate shared stock. A completed legacy order is not itself a blocker once its cancellation path is no longer available, but any pending return is independently checked. Real-PostgreSQL tests cover both blockers.

### Migration ordering across the stacked return and POS gates

The reverse-carrier assignment migration uses timestamp `1800006000000`. POS location bootstrap uses the distinct timestamp `1800006500000`, followed by receiving at `1800007000000`, counts/transfers at `1800008000000`, and the checkout/shift/stock-snapshot/activation migrations from `1800009000000` through `1800013000000`. Keep timestamps unique across the stack; production startup must include the highest migration in the release cohort.

### Return detail API contract

Reverse-carrier assignments are returned as the camel-case `reverseAssignments` JSON property. SQL aliases must remain quoted so PostgreSQL does not lowercase this API field.

The receiving and count/transfer PostgreSQL fixtures must import the renamed `1800006500000-AddPosLocationBootstrap` migration before applying their Gate C migrations.


## Offline POS sales against activated location-managed stock

Offline local POS sales are accepted even when the cashier's recorded location quantity is lower than the quantity already sold. The sync path floors only the selected location balance at zero, reduces the compatibility Product.stock total by the quantity that was actually present there, and records the oversold remainder in the inventory movement note. It never borrows stock from another location or creates a negative location balance.

Voiding an offline location-managed sale restores only the negative quantity recorded by its original sale movements, at the exact original location. If the selected location was empty and the movement records zero actual deduction, voiding creates no stock. Online sales remain strict and are rejected when the configured location cannot fulfil the full quantity.

The operator must reconcile the physical count after offline overselling. The sale and its payment remain recorded; the stock movement is an auditable correction of the last known quantity, not proof that the physical count was accurate.
