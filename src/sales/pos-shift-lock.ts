/**
 * Shared transaction-scoped lock for a cashier's POS drawer.
 *
 * Local POS sale creation and shift closing must use the same key. The lock
 * makes their commit order explicit: a sale that acquires it first commits
 * before the close snapshot; a close that acquires it first closes the shift
 * before the later sale proceeds.
 */
export async function lockPosCashierShift(
  manager: { query: (sql: string, parameters?: any[]) => Promise<any> },
  sellerId: number,
  cashierUserId: number,
): Promise<void> {
  await manager.query(
    `SELECT pg_advisory_xact_lock(hashtextextended(
       'kentexa:pos-shift:' || $1::text || ':' || $2::text, 0
     ))`,
    [sellerId, cashierUserId],
  );
}
