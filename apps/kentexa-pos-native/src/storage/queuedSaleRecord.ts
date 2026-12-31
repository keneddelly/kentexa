import type { QueuedSale } from "./posDatabase";

export type QueuedSaleRow = {
  client_sale_id: string;
  scope_key: string;
  payload_json: string;
  status: "waiting" | "failed";
  error_message: string | null;
  created_at: string;
};

export const DAMAGED_QUEUED_SALE_MESSAGE =
  "Saved sale record is damaged or inconsistent. It was held for manual review and will not be sent.";

/** Decode one SQLite queue row without allowing one damaged record to break the entire queue. */
export function decodeQueuedSaleRow(row: QueuedSaleRow): {
  entry: QueuedSale;
  damaged: boolean;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.payload_json);
  } catch {
    parsed = null;
  }
  const record = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : null;
  const body = record?.body && typeof record.body === "object" && !Array.isArray(record.body)
    ? record.body as Record<string, unknown>
    : null;
  const rawItems = body && Array.isArray(body.items) ? body.items : null;
  const itemsValid = !!rawItems && rawItems.length > 0 &&
    rawItems.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const line = item as Record<string, unknown>;
      return Number.isSafeInteger(line.productId) && Number(line.productId) > 0 &&
        Number.isSafeInteger(line.quantity) && Number(line.quantity) > 0 &&
        Number.isSafeInteger(line.unitPrice) && Number(line.unitPrice) >= 0 &&
        Number.isSafeInteger(Number(line.quantity) * Number(line.unitPrice)) &&
        (line.lineDiscount === undefined ||
          (Number.isSafeInteger(line.lineDiscount) && Number(line.lineDiscount) >= 0 &&
            Number(line.lineDiscount) <= Number(line.quantity) * Number(line.unitPrice)));
    });
  const validPaymentMethods = ["cash", "mpesa", "airtel_money", "tigo_pesa", "halopesa", "bank"];
  const rawPayments = body && body.payments !== undefined ? body.payments : [];
  const paymentList: unknown[] = Array.isArray(rawPayments) ? rawPayments : [];
  const paymentsValid = Array.isArray(rawPayments) && paymentList.every((payment) => {
    if (!payment || typeof payment !== "object" || Array.isArray(payment)) return false;
    const part = payment as Record<string, unknown>;
    return typeof part.method === "string" && validPaymentMethods.includes(part.method) &&
      Number.isSafeInteger(part.amount) && Number(part.amount) > 0;
  });
  const lineSubtotal = itemsValid && rawItems
    ? rawItems.reduce<number>((sum, item) => {
        const line = item as Record<string, unknown>;
        const gross = Number(line.quantity) * Number(line.unitPrice);
        const discount = Number(line.lineDiscount ?? 0);
        return sum + gross - discount;
      }, 0)
    : NaN;
  const saleDiscount = Number(body?.discountAmount ?? 0);
  const saleTotal = lineSubtotal - saleDiscount;
  const paymentSum = paymentsValid
    ? paymentList.reduce<number>((sum, payment) => sum + Number((payment as Record<string, unknown>).amount), 0)
    : NaN;
  const paymentRelationshipsValid = Number.isSafeInteger(lineSubtotal) && lineSubtotal >= 0 &&
    Number.isSafeInteger(saleDiscount) && saleDiscount >= 0 && saleDiscount <= lineSubtotal &&
    Number.isSafeInteger(saleTotal) && saleTotal >= 0 &&
    Number.isSafeInteger(paymentSum) &&
    (body?.amountPaid === undefined ||
      (Number(body.amountPaid) === Math.min(paymentSum, saleTotal) &&
        (body.credit === true || body.isCod === true || Number(body.amountPaid) === saleTotal))) &&
    (body?.paymentMethod === undefined ||
      body.paymentMethod === (paymentList[0]
        ? (paymentList[0] as Record<string, unknown>).method
        : "cash"));
  const cashierValid = body && body.cashierUserId !== undefined
    ? Number.isSafeInteger(body.cashierUserId) && Number(body.cashierUserId) > 0 &&
      typeof body.cashierPinProof === "string" && /^[a-f0-9]{64}$/i.test(body.cashierPinProof)
    : body?.cashierPinProof === undefined;
  const valid = !!record && !!body &&
    String(record.clientSaleId ?? "").toLowerCase() === row.client_sale_id.toLowerCase() &&
    String(record.scopeKey ?? "") === row.scope_key &&
    String(body.clientSaleId ?? "").toLowerCase() === row.client_sale_id.toLowerCase() &&
    body.channel === "local_pos" && itemsValid && paymentsValid && paymentRelationshipsValid && cashierValid &&
    (body.paymentMethod === undefined ||
      (typeof body.paymentMethod === "string" && validPaymentMethods.includes(body.paymentMethod))) &&
    (body.credit === undefined || typeof body.credit === "boolean") &&
    (body.isCod === undefined || typeof body.isCod === "boolean") &&
    (body.toShip === undefined || typeof body.toShip === "boolean") &&
    (body.stockLocationId === undefined ||
      (Number.isSafeInteger(body.stockLocationId) && Number(body.stockLocationId) > 0)) &&
    (body.customerName === undefined || typeof body.customerName === "string") &&
    (body.customerPhone === undefined || typeof body.customerPhone === "string") &&
    (body.discountAmount === undefined ||
      (Number.isSafeInteger(body.discountAmount) && Number(body.discountAmount) >= 0)) &&
    (body.amountPaid === undefined ||
      (Number.isSafeInteger(body.amountPaid) && Number(body.amountPaid) >= 0)) &&
    typeof record.createdAt === "string" &&
    Number.isFinite(Date.parse(record.createdAt)) &&
    record.createdAt === row.created_at;
  if (!valid) {
    return {
      damaged: true,
      entry: {
        clientSaleId: row.client_sale_id,
        scopeKey: row.scope_key,
        body: { clientSaleId: row.client_sale_id },
        createdAt: row.created_at,
        status: "failed",
        error: DAMAGED_QUEUED_SALE_MESSAGE,
      },
    };
  }
  return {
    damaged: false,
    entry: {
      ...(record as unknown as QueuedSale),
      status: row.status,
      error: row.error_message,
    },
  };
}

export function normalizeQueuedSaleCreatedAt(createdAt: string | null | undefined, fallback: string): string {
  const value = createdAt || fallback;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new Error("POS_INVALID_QUEUED_SALE_TIMESTAMP");
  }
  return value;
}
