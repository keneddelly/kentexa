import { AddPosStockAllocations1799270000000 } from './1799270000000-AddPosStockAllocations';

describe('AddPosStockAllocations1799270000000 — durable allocation schema', () => {
  it('creates order/product identity, exact deduction link, and protected reversal state', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddPosStockAllocations1799270000000().up(runner);
    const ddl = executed.join('\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_stock_allocation');
    expect(ddl).toContain('UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_allocation_order_product"');
    expect(ddl).toContain('FOREIGN KEY ("deductionMovementId") REFERENCES public.inventory_movement(id) ON DELETE RESTRICT');
    expect(ddl).toContain('FOREIGN KEY ("reversalMovementId") REFERENCES public.inventory_movement(id) ON DELETE RESTRICT');
    expect(ddl).toContain('CHECK (quantity > 0)');
    expect(ddl).toContain('"stockMode" = \'location_managed\' AND "stockLocationId" IS NOT NULL');
    expect(ddl).toContain('status = \'reversed\' AND "reversalMovementId" IS NOT NULL AND "reversedAt" IS NOT NULL');
    expect(executed.some((sql) => sql.includes('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_allocation_deduction_movement"'))).toBe(true);
    expect(executed.some((sql) => sql.includes('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_allocation_reversal_movement"'))).toBe(true);
  });

  it('does not backfill historical orders or inventory movements', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddPosStockAllocations1799270000000().up(runner);
    expect(executed.some((sql) => /INSERT\s+INTO/i.test(sql))).toBe(false);
    expect(executed.some((sql) => /UPDATE\s+public\.(?:"order"|inventory_movement)/i.test(sql))).toBe(false);
  });

  it('blocks destructive rollback of operational allocation history', async () => {
    await expect(new AddPosStockAllocations1799270000000().down()).rejects.toThrow('intentionally non-reversible');
  });
});
