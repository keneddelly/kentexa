import {
  acknowledgeSale,
  listQueuedSales,
  markSaleFailed,
  type QueuedSale,
} from "../storage/posDatabase";

export type SaleSyncSummary = {
  sent: number;
  failed: number;
  waiting: number;
  stoppedForNetworkOrAuth: boolean;
};

/**
 * Synchronizes only the queue owned by the currently authenticated till scope.
 * The caller must derive scopeKey from a freshly validated active auth context.
 */
const syncInFlight = new Map<string, Promise<SaleSyncSummary>>();

/**
 * Coalesce concurrent sync triggers for the same till scope. App foreground,
 * connectivity and manual retry events can fire together; only one worker may
 * inspect/send a scope queue at a time. Different business scopes remain
 * independent.
 */
export function syncQueuedSales(
  activeScopeKey: string,
  postSale: (body: Record<string, unknown>) => Promise<unknown>,
): Promise<SaleSyncSummary> {
  if (!activeScopeKey.trim()) return Promise.reject(new Error("POS_SCOPE_REQUIRED"));
  const existing = syncInFlight.get(activeScopeKey);
  if (existing) return existing;

  const run = syncQueuedSalesOnce(activeScopeKey, postSale);
  syncInFlight.set(activeScopeKey, run);
  void run.finally(() => {
    if (syncInFlight.get(activeScopeKey) === run) syncInFlight.delete(activeScopeKey);
  }).catch(() => {});
  return run;
}

async function syncQueuedSalesOnce(
  activeScopeKey: string,
  postSale: (body: Record<string, unknown>) => Promise<unknown>,
): Promise<SaleSyncSummary> {
  if (!activeScopeKey.trim()) throw new Error("POS_SCOPE_REQUIRED");
  const summary: SaleSyncSummary = {
    sent: 0,
    failed: 0,
    waiting: 0,
    stoppedForNetworkOrAuth: false,
  };
  const entries: QueuedSale[] = await listQueuedSales(activeScopeKey);

  for (const entry of entries) {
    // Defence in depth: database query is scoped and every row is checked again.
    if (entry.scopeKey !== activeScopeKey) {
      summary.waiting += 1;
      continue;
    }
    if (entry.status === "failed") {
      summary.failed += 1;
      continue;
    }
    try {
      // clientSaleId remains in the body; backend must enforce idempotency for retries.
      await postSale(entry.body);
      const acknowledged = await acknowledgeSale(activeScopeKey, entry.clientSaleId);
      if (acknowledged) summary.sent += 1;
      else summary.waiting += 1;
    } catch (error) {
      const status = typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : 0;
      if (!status || status === 401 || status === 403 || status === 408 ||
          status === 429 || status >= 500) {
        summary.waiting += 1;
        summary.stoppedForNetworkOrAuth = true;
        break;
      }
      const message = error instanceof Error ? error.message : "Sale rejected by server";
      await markSaleFailed(activeScopeKey, entry.clientSaleId, message);
      summary.failed += 1;
    }
  }
  return summary;
}
