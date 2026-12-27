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
        (line.lineDiscount === undefined ||
          (Number.isSafeInteger(line.lineDiscount) && Number(line.lineDiscount) >= 0));
    });
  const valid = !!record && !!body &&
    String(record.clientSaleId ?? "").toLowerCase() === row.client_sale_id.toLowerCase() &&
    String(record.scopeKey ?? "") === row.scope_key &&
    String(body.clientSaleId ?? "").toLowerCase() === row.client_sale_id.toLowerCase() &&
    body.channel === "local_pos" && itemsValid &&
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
