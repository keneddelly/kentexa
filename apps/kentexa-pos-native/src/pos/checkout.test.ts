import test from "node:test";
import assert from "node:assert/strict";
import { calculatePayment, validateCart, buildSalePayload, addCartLine } from "./checkout";
import type { PosProduct } from "./catalogue";
import { canSwitchToRole, createPosScopeKey, parseNativeAuthContext, type NativeActiveContext } from "../auth/roleContext";
import { DAMAGED_QUEUED_SALE_MESSAGE, decodeQueuedSaleRow, normalizeQueuedSaleCreatedAt } from "../storage/queuedSaleRecord";

const cart = [{ productId: 12, name: "Test item", quantity: 2, unitPrice: 1000, stock: 5 }];
const id = "123e4567-e89b-42d3-a456-426614174000";

test("cash change is returned only from cash and sale amount is capped at total", () => {
  const totals = calculatePayment(1500, [{ method: "cash", amount: 2000 }]);
  assert.equal(totals.change, 500);
  const payload = buildSalePayload({ clientSaleId: id, cart, payments: [{ method: "cash", amount: 2500 }] });
  assert.equal(payload.amountPaid, 2000);
  assert.deepEqual(payload.payments, [{ method: "cash", amount: 2000 }]);
});

test("non-cash overpayment is rejected", () => {
  assert.throws(() => buildSalePayload({ clientSaleId: id, cart, payments: [{ method: "mpesa", amount: 2500 }] }), /POS_NON_CASH_OVERPAYMENT/);
});

test("incomplete normal payment is rejected but credit may remain unpaid", () => {
  assert.throws(() => buildSalePayload({ clientSaleId: id, cart, payments: [{ method: "cash", amount: 500 }] }), /POS_PAYMENT_INCOMPLETE/);
  assert.equal(buildSalePayload({ clientSaleId: id, cart, payments: [], credit: true }).credit, true);
});

test("invalid identifiers, stock quantities and missing managed stock location fail closed", () => {
  assert.throws(() => buildSalePayload({ clientSaleId: "bad", cart, payments: [{ method: "cash", amount: 2000 }] }), /POS_INVALID_CLIENT_SALE_ID/);
  assert.equal(validateCart([{ ...cart[0], quantity: 6 }]), "POS_INSUFFICIENT_STOCK");
  assert.throws(() => buildSalePayload({ clientSaleId: id, cart, payments: [{ method: "cash", amount: 2000 }], requiresStockLocation: true }), /POS_STOCK_LOCATION_REQUIRED/);
});

test("adding products respects stock and merges same product quantities", () => {
  const product: PosProduct = { id: 12, name: "Test item", sku: null, barcode: null, category: null, price: 1000, stock: 5, image: null, costPrice: null };
  assert.equal(addCartLine(product, 2, []).length, 1);
  assert.equal(addCartLine(product, 2, cart)[0].quantity, 4);
  assert.throws(() => addCartLine(product, 4, cart), /POS_INSUFFICIENT_STOCK/);
});

test("cashier attribution requires a 64-character PIN proof", () => {
  assert.throws(() => buildSalePayload({ clientSaleId: id, cart, payments: [{ method: "cash", amount: 2000 }], cashierUserId: 42 }), /POS_CASHIER_PROOF_REQUIRED/);
  const payload = buildSalePayload({ clientSaleId: id, cart, payments: [{ method: "cash", amount: 2000 }], cashierUserId: 42, cashierPinProof: "a".repeat(64) });
  assert.equal(payload.cashierUserId, 42);
  assert.equal(payload.cashierPinProof, "a".repeat(64));
});

test("fractional TZS prices, discounts and payment amounts are rejected before submission", () => {
  assert.equal(validateCart([{ ...cart[0], unitPrice: 1000.5 }]), "POS_INVALID_CART_LINE");
  assert.throws(() => buildSalePayload({ clientSaleId: id, cart, payments: [{ method: "cash", amount: 2000.5 }] }), /POS_INVALID_PAYMENT_PART/);
  assert.throws(() => buildSalePayload({ clientSaleId: id, cart, payments: [{ method: "cash", amount: 2000 }], discountAmount: 0.5 }), /POS_INVALID_DISCOUNT_AMOUNT/);
});

test("unsafe integer totals and payment sums are rejected", () => {
  assert.throws(() => buildSalePayload({
    clientSaleId: id,
    cart: [{ productId: 12, name: "Large item", quantity: 2, unitPrice: Number.MAX_SAFE_INTEGER, stock: 5 }],
    payments: [],
    credit: true,
  }), /POS_TOTAL_OUT_OF_RANGE/);
  assert.throws(() => buildSalePayload({
    clientSaleId: id,
    cart,
    payments: [{ method: "cash", amount: Number.MAX_SAFE_INTEGER }, { method: "cash", amount: 1 }],
    credit: true,
  }), /POS_PAYMENT_TOTAL_OUT_OF_RANGE/);
});


test("POS scope key isolates users, roles, context versions and business scopes", () => {
  const context = (overrides: Partial<NativeActiveContext> = {}): NativeActiveContext => ({
    userId: 7, accountRoleId: 12, roleType: "seller", contextVersion: 3,
    workspaceId: 20, sellerId: 30, commerceProfileId: 40, ...overrides,
  });
  const base = createPosScopeKey(context());
  assert.notEqual(createPosScopeKey(context({ userId: 8 })), base);
  assert.notEqual(createPosScopeKey(context({ accountRoleId: 13 })), base);
  assert.notEqual(createPosScopeKey(context({ contextVersion: 4 })), base);
  assert.notEqual(createPosScopeKey(context({ workspaceId: 21 })), base);
  assert.notEqual(createPosScopeKey(context({ sellerId: 31 })), base);
  assert.notEqual(createPosScopeKey(context({ commerceProfileId: 41 })), base);
  assert.equal(createPosScopeKey(context({ workspaceId: null, sellerId: null, commerceProfileId: null })), "7:12:3:0:0:0");
});

test("auth context rejects an active role absent from available roles", () => {
  assert.throws(() => parseNativeAuthContext({
    user: {},
    activeContext: { userId: 7, accountRoleId: 99, roleType: "seller", contextVersion: 3 },
    availableRoles: [{ accountRoleId: 12, roleType: "seller", status: "active", switchable: true }],
  }), /ACTIVE_ROLE_NOT_IN_AVAILABLE_ROLES/);
});

test("role switching requires an active, explicitly switchable target", () => {
  const roles = [
    { accountRoleId: 12, roleType: "seller", status: "active", switchable: true },
    { accountRoleId: 13, roleType: "buyer", status: "active", switchable: false },
    { accountRoleId: 14, roleType: "agent", status: "suspended", switchable: true },
  ];
  assert.equal(canSwitchToRole(roles, 12), true);
  assert.equal(canSwitchToRole(roles, 13), false);
  assert.equal(canSwitchToRole(roles, 14), false);
  assert.equal(canSwitchToRole(roles, 15), false);
});


test("offline queue decoder quarantines malformed JSON without throwing", () => {
  const decoded = decodeQueuedSaleRow({
    client_sale_id: id,
    scope_key: "scope-a",
    payload_json: "{not-json",
    status: "waiting",
    error_message: null,
    created_at: "2026-12-27T10:00:00.000Z",
  });
  assert.equal(decoded.damaged, true);
  assert.equal(decoded.entry.status, "failed");
  assert.equal(decoded.entry.error, DAMAGED_QUEUED_SALE_MESSAGE);
  assert.equal(decoded.entry.body.clientSaleId, id);
});

test("offline queue decoder rejects mismatched scope and client sale identity", () => {
  const payload = {
    clientSaleId: id,
    scopeKey: "scope-b",
    body: { clientSaleId: id, channel: "local_pos", items: [{ productId: 12, quantity: 1, unitPrice: 1000, lineDiscount: 0 }] },
    createdAt: "2026-12-27T10:00:00.000Z",
    status: "waiting",
    error: null,
  };
  const decoded = decodeQueuedSaleRow({
    client_sale_id: id,
    scope_key: "scope-a",
    payload_json: JSON.stringify(payload),
    status: "waiting",
    error_message: null,
    created_at: payload.createdAt,
  });
  assert.equal(decoded.damaged, true);
  assert.equal(decoded.entry.status, "failed");
});

test("offline queue decoder accepts only internally consistent records", () => {
  const payload = {
    clientSaleId: id,
    scopeKey: "scope-a",
    body: { clientSaleId: id, channel: "local_pos", items: [{ productId: 12, quantity: 1, unitPrice: 1000, lineDiscount: 0 }] },
    createdAt: "2026-12-27T10:00:00.000Z",
    status: "waiting",
    error: null,
  };
  const decoded = decodeQueuedSaleRow({
    client_sale_id: id,
    scope_key: "scope-a",
    payload_json: JSON.stringify(payload),
    status: "waiting",
    error_message: null,
    created_at: payload.createdAt,
  });
  assert.equal(decoded.damaged, false);
  assert.equal(decoded.entry.status, "waiting");
  assert.deepEqual(decoded.entry.body.items, [{ productId: 12, quantity: 1, unitPrice: 1000, lineDiscount: 0 }]);
});

test("offline queue decoder rejects timestamps that disagree with the SQLite row", () => {
  const payload = {
    clientSaleId: id, scopeKey: "scope-a",
    body: { clientSaleId: id, channel: "local_pos", items: [{ productId: 12, quantity: 1, unitPrice: 1000, lineDiscount: 0 }] },
    createdAt: "2026-12-27T10:00:00.000Z", status: "waiting", error: null,
  };
  const decoded = decodeQueuedSaleRow({
    client_sale_id: id, scope_key: "scope-a", payload_json: JSON.stringify(payload),
    status: "waiting", error_message: null, created_at: "2026-12-27T10:01:00.000Z",
  });
  assert.equal(decoded.damaged, true);
  assert.equal(decoded.entry.status, "failed");
});

test("offline queue decoder rejects records without a local POS item payload", () => {
  const payload = {
    clientSaleId: id, scopeKey: "scope-a",
    body: { clientSaleId: id, channel: "local_pos", items: [] },
    createdAt: "2026-12-27T10:00:00.000Z", status: "waiting", error: null,
  };
  const decoded = decodeQueuedSaleRow({
    client_sale_id: id, scope_key: "scope-a", payload_json: JSON.stringify(payload),
    status: "waiting", error_message: null, created_at: payload.createdAt,
  });
  assert.equal(decoded.damaged, true);
});

test("offline queue decoder rejects invalid line quantities and fractional TZS", () => {
  const payload = {
    clientSaleId: id, scopeKey: "scope-a",
    body: { clientSaleId: id, channel: "local_pos", items: [{ productId: 12, quantity: 1.5, unitPrice: 1000 }] },
    createdAt: "2026-12-27T10:00:00.000Z", status: "waiting", error: null,
  };
  const decoded = decodeQueuedSaleRow({
    client_sale_id: id, scope_key: "scope-a", payload_json: JSON.stringify(payload),
    status: "waiting", error_message: null, created_at: payload.createdAt,
  });
  assert.equal(decoded.damaged, true);
});

test("queued sale timestamp normalization uses the same fallback for payload and row", () => {
  const fallback = "2026-12-27T12:00:00.000Z";
  assert.equal(normalizeQueuedSaleCreatedAt("", fallback), fallback);
  assert.equal(normalizeQueuedSaleCreatedAt(undefined, fallback), fallback);
});

test("queued sale timestamp normalization rejects invalid supplied timestamps", () => {
  assert.throws(() => normalizeQueuedSaleCreatedAt("not-a-date", "2026-12-27T12:00:00.000Z"), /POS_INVALID_QUEUED_SALE_TIMESTAMP/);
});

test("offline queue decoder rejects malformed payment parts and cashier proofs", () => {
  const base = {
    clientSaleId: id, scopeKey: "scope-a",
    body: {
      clientSaleId: id, channel: "local_pos",
      items: [{ productId: 12, quantity: 1, unitPrice: 1000, lineDiscount: 0 }],
      amountPaid: 1000, paymentMethod: "cash",
      payments: [{ method: "cash", amount: 1000 }],
    },
    createdAt: "2026-12-27T10:00:00.000Z", status: "waiting", error: null,
  };
  const row = (body: Record<string, unknown>) => ({
    client_sale_id: id, scope_key: "scope-a",
    payload_json: JSON.stringify({ ...base, body }),
    status: "waiting" as const, error_message: null, created_at: base.createdAt,
  });
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, payments: [{ method: "cash", amount: 10.5 }] })).damaged, true);
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, cashierUserId: 42, cashierPinProof: "1234" })).damaged, true);
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, payments: "cash" })).damaged, true);
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, stockLocationId: 0 })).damaged, true);
});


test("offline queue decoder rejects internally inconsistent sale totals and payment metadata", () => {
  const base = {
    clientSaleId: id, scopeKey: "scope-a",
    body: {
      clientSaleId: id, channel: "local_pos",
      items: [{ productId: 12, quantity: 1, unitPrice: 1000, lineDiscount: 0 }],
      discountAmount: 100, amountPaid: 900, paymentMethod: "cash",
      payments: [{ method: "cash", amount: 900 }],
    },
    createdAt: "2026-12-27T10:00:00.000Z", status: "waiting", error: null,
  };
  const row = (body: Record<string, unknown>) => ({
    client_sale_id: id, scope_key: "scope-a",
    payload_json: JSON.stringify({ ...base, body }),
    status: "waiting" as const, error_message: null, created_at: base.createdAt,
  });
  assert.equal(decodeQueuedSaleRow(row(base.body)).damaged, false);
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, amountPaid: 800 })).damaged, true);
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, payments: [{ method: "cash", amount: 800 }] })).damaged, true);
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, paymentMethod: "mpesa" })).damaged, true);
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, discountAmount: 1001 })).damaged, true);
  assert.equal(decodeQueuedSaleRow(row({
    ...base.body, items: [{ productId: 12, quantity: 1, unitPrice: 1000, lineDiscount: 1001 }],
  })).damaged, true);
});

test("offline queue decoder permits partial payment only for credit or COD sales", () => {
  const base = {
    clientSaleId: id, scopeKey: "scope-a",
    body: {
      clientSaleId: id, channel: "local_pos",
      items: [{ productId: 12, quantity: 1, unitPrice: 1000, lineDiscount: 0 }],
      amountPaid: 400, paymentMethod: "cash",
      payments: [{ method: "cash", amount: 400 }],
    },
    createdAt: "2026-12-27T10:00:00.000Z", status: "waiting", error: null,
  };
  const row = (body: Record<string, unknown>) => ({
    client_sale_id: id, scope_key: "scope-a",
    payload_json: JSON.stringify({ ...base, body }),
    status: "waiting" as const, error_message: null, created_at: base.createdAt,
  });
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, credit: true })).damaged, false);
  assert.equal(decodeQueuedSaleRow(row({ ...base.body, isCod: true })).damaged, false);
  assert.equal(decodeQueuedSaleRow(row(base.body)).damaged, true);
});


test("all native POS tender methods survive checkout payload construction", () => {
  const methods = ["cash", "mpesa", "airtel_money", "tigo_pesa", "halopesa", "bank"] as const;
  for (const method of methods) {
    const payload = buildSalePayload({ clientSaleId: id, cart, payments: [{ method, amount: 2000 }] });
    assert.deepEqual(payload.payments, [{ method, amount: 2000 }]);
    assert.equal(payload.paymentMethod, method);
    assert.equal(payload.amountPaid, 2000);
  }
});

test("split native tender preserves cash, M-Pesa, Airtel, Tigo, HaloPesa and bank separately", () => {
  const methods = ["cash", "mpesa", "airtel_money", "tigo_pesa", "halopesa", "bank"] as const;
  const payments = methods.map((method) => ({ method, amount: 1000 }));
  const splitCart = [{ ...cart[0], quantity: 6, stock: 10 }];
  const payload = buildSalePayload({ clientSaleId: id, cart: splitCart, payments });
  assert.deepEqual(payload.payments, payments);
  assert.equal(payload.amountPaid, 6000);
});
