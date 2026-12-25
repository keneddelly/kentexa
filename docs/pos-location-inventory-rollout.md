# POS outlet and location-aware inventory rollout

Status: design/audit note for PR #675. This document does not enable location-aware stock or change runtime behavior.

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

- Gate A: complete outlet/location schema and migration tests (current PR foundation).
- Gate B: explicit product/workspace location configuration and an auditable bootstrap/reconciliation operation; fail closed on mismatches.
- Gate C: transactional location receiving, counting, and transfer ledger with real-PostgreSQL concurrency tests.
- Gate D: refactor online order creation/checkout and cancellation into an idempotent atomic stock-reservation lifecycle; prove payment and retry compatibility.
- Gate E: add location-aware POS sales with original-location offline sync semantics.
- Gate F: enable by a controlled feature flag for a small workspace cohort; reconcile totals and monitor before expansion.

## Explicit non-goals for this PR

- No production migration or deployment.
- No backfill or splitting of existing `Product.stock`.
- No changes to marketplace checkout, order/payment lifecycle, POS sale behavior, or inventory mutation paths.
- No automatic outlet creation for legacy sellers.
