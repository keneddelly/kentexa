import * as SQLite from "expo-sqlite";
import { DAMAGED_QUEUED_SALE_MESSAGE, decodeQueuedSaleRow } from "./queuedSaleRecord";

const DATABASE_NAME = "kentexa-pos.db";
let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function database(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS pos_catalog (
          scope_key TEXT NOT NULL,
          product_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (scope_key, product_id)
        );
        CREATE TABLE IF NOT EXISTS pos_sale_queue (
          client_sale_id TEXT PRIMARY KEY NOT NULL,
          scope_key TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('waiting', 'failed')),
          error_message TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_pos_sale_queue_scope_status_created
          ON pos_sale_queue(scope_key, status, created_at);
        CREATE TABLE IF NOT EXISTS pos_metadata (
          scope_key TEXT NOT NULL,
          metadata_key TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (scope_key, metadata_key)
        );
      `);
      return db;
    })().catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

const now = () => new Date().toISOString();
const parseJson = <T>(value: string): T => JSON.parse(value) as T;
const SALE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type QueuedSale = {
  clientSaleId: string;
  scopeKey: string;
  body: Record<string, unknown> & { clientSaleId: string };
  createdAt: string;
  status: "waiting" | "failed";
  error: string | null;
};

function assertScope(scopeKey: string): void {
  if (typeof scopeKey !== "string" || !scopeKey.trim() || scopeKey.length > 512) {
    throw new Error("POS_SCOPE_REQUIRED");
  }
}

/** Replace the cached catalogue for this exact till context only. */
export async function saveCatalog(scopeKey: string, products: Array<{ id: string | number; [key: string]: unknown }>): Promise<void> {
  assertScope(scopeKey);
  if (!Array.isArray(products)) throw new Error("INVALID_POS_CATALOG");
  const db = await database();
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM pos_catalog WHERE scope_key = ?", scopeKey);
    const stamp = now();
    for (const product of products) {
      if (product.id === undefined || product.id === null) continue;
      await db.runAsync(
        "INSERT INTO pos_catalog(scope_key, product_id, payload_json, updated_at) VALUES (?, ?, ?, ?)",
        scopeKey, String(product.id), JSON.stringify(product), stamp,
      );
    }
  });
}

export async function loadCatalog<T extends Record<string, unknown> = Record<string, unknown>>(scopeKey: string): Promise<T[]> {
  assertScope(scopeKey);
  const db = await database();
  const rows = await db.getAllAsync<{ payload_json: string }>(
    "SELECT payload_json FROM pos_catalog WHERE scope_key = ? ORDER BY product_id",
    scopeKey,
  );
  return rows.map((row) => parseJson<T>(row.payload_json));
}

/** Persist an offline sale once. Reusing an id with a different body/scope is rejected. */
export async function enqueueSale(entry: QueuedSale): Promise<void> {
  assertScope(entry.scopeKey);
  const id = String(entry.clientSaleId || "").toLowerCase();
  const bodyId = String(entry.body?.clientSaleId || "").toLowerCase();
  if (!SALE_ID.test(id) || bodyId !== id) throw new Error("POS_INVALID_CLIENT_SALE_ID");
  const stamp = now();
  const createdAt = entry.createdAt || stamp;
  if (typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt))) {
    throw new Error("POS_INVALID_QUEUED_SALE_TIMESTAMP");
  }
  const db = await database();
  // Keep the payload timestamp identical to the indexed SQLite column.
  const payload = JSON.stringify({ ...entry, clientSaleId: id, createdAt });
  // Let SQLite's primary-key constraint arbitrate concurrent enqueue attempts.
  // A losing insert is then compared against the winner's exact scope and payload.
  await db.runAsync(
    `INSERT INTO pos_sale_queue(
       client_sale_id, scope_key, payload_json, status, error_message, created_at, updated_at
     ) VALUES (?, ?, ?, 'waiting', NULL, ?, ?)
     ON CONFLICT(client_sale_id) DO NOTHING`,
    id, entry.scopeKey, payload, createdAt, stamp,
  );
  const stored = await db.getFirstAsync<{ scope_key: string; payload_json: string }>(
    "SELECT scope_key, payload_json FROM pos_sale_queue WHERE client_sale_id = ?",
    id,
  );
  if (!stored || stored.scope_key !== entry.scopeKey || stored.payload_json !== payload) {
    throw new Error("POS_CLIENT_SALE_ID_CONFLICT");
  }
}

export async function listQueuedSales(scopeKey: string): Promise<QueuedSale[]> {
  assertScope(scopeKey);
  const db = await database();
  const rows = await db.getAllAsync<{
    client_sale_id: string;
    scope_key: string;
    payload_json: string;
    status: "waiting" | "failed";
    error_message: string | null;
    created_at: string;
  }>(
    "SELECT client_sale_id, scope_key, payload_json, status, error_message, created_at FROM pos_sale_queue WHERE scope_key = ? ORDER BY created_at ASC",
    scopeKey,
  );
  const entries: QueuedSale[] = [];
  for (const row of rows) {
    const decoded = decodeQueuedSaleRow(row);
    if (decoded.damaged) {
      if (row.status !== "failed" || row.error_message !== DAMAGED_QUEUED_SALE_MESSAGE) {
        await db.runAsync(
          "UPDATE pos_sale_queue SET status = 'failed', error_message = ?, updated_at = ? WHERE scope_key = ? AND client_sale_id = ?",
          DAMAGED_QUEUED_SALE_MESSAGE, now(), scopeKey, row.client_sale_id,
        );
      }
    }
    entries.push(decoded.entry);
  }
  return entries;
}

export async function markSaleFailed(scopeKey: string, clientSaleId: string, error: string): Promise<boolean> {
  assertScope(scopeKey);
  const db = await database();
  const result = await db.runAsync(
    "UPDATE pos_sale_queue SET status = 'failed', error_message = ?, updated_at = ? WHERE scope_key = ? AND client_sale_id = ?",
    String(error).slice(0, 1000), now(), scopeKey, clientSaleId.toLowerCase(),
  );
  return result.changes === 1;
}

/** Delete only after the server confirms acceptance, and only from the matching till scope. */
export async function acknowledgeSale(scopeKey: string, clientSaleId: string): Promise<boolean> {
  assertScope(scopeKey);
  const db = await database();
  const result = await db.runAsync(
    "DELETE FROM pos_sale_queue WHERE scope_key = ? AND client_sale_id = ?",
    scopeKey, clientSaleId.toLowerCase(),
  );
  return result.changes === 1;
}

export async function setScopedMetadata(scopeKey: string, key: string, value: unknown): Promise<void> {
  assertScope(scopeKey);
  if (!key.trim() || key.length > 128) throw new Error("POS_METADATA_KEY_REQUIRED");
  const db = await database();
  await db.runAsync(
    `INSERT INTO pos_metadata(scope_key, metadata_key, payload_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(scope_key, metadata_key) DO UPDATE SET
       payload_json = excluded.payload_json, updated_at = excluded.updated_at`,
    scopeKey, key, JSON.stringify(value), now(),
  );
}

export async function getScopedMetadata<T>(scopeKey: string, key: string): Promise<T | null> {
  assertScope(scopeKey);
  const db = await database();
  const row = await db.getFirstAsync<{ payload_json: string }>(
    "SELECT payload_json FROM pos_metadata WHERE scope_key = ? AND metadata_key = ?",
    scopeKey, key,
  );
  return row ? parseJson<T>(row.payload_json) : null;
}
