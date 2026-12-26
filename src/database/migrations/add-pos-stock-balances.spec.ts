import { AddPosStockBalances1799260000000 } from './1799260000000-AddPosStockBalances';

describe('AddPosStockBalances1799260000000 — partial-schema-safe migration', () => {
  const run = async (existingColumns: Set<string> = new Set(), existingForeignKey = false) => {
    const executed: string[] = [];
    const queryRunner: any = {
      hasColumn: jest.fn(async (_table: string, column: string) => existingColumns.has(column)),
      query: jest.fn(async (sql: string) => {
        executed.push(sql);
        if (sql.includes('FROM pg_constraint')) return existingForeignKey ? [{ present: true }] : [];
        return [];
      }),
    };
    await new AddPosStockBalances1799260000000().up(queryRunner);
    return { executed, queryRunner };
  };

  it('adds both nullable movement columns when neither exists', async () => {
    const { executed } = await run();
    expect(executed.some((sql) => sql.includes('ADD COLUMN "stockLocationId" integer NULL'))).toBe(true);
    expect(executed.some((sql) => sql.includes('ADD COLUMN "locationBalanceAfter" integer NULL'))).toBe(true);
  });

  it('repairs a partial schema by adding only the missing movement column', async () => {
    const { executed, queryRunner } = await run(new Set(['stockLocationId']));
    expect(queryRunner.hasColumn).toHaveBeenCalledWith('inventory_movement', 'stockLocationId');
    expect(queryRunner.hasColumn).toHaveBeenCalledWith('inventory_movement', 'locationBalanceAfter');
    expect(executed.some((sql) => sql.includes('ADD COLUMN "stockLocationId"'))).toBe(false);
    expect(executed.some((sql) => sql.includes('ADD COLUMN "locationBalanceAfter" integer NULL'))).toBe(true);
  });

  it('does not add an existing location foreign key again', async () => {
    const { executed } = await run(new Set(['stockLocationId', 'locationBalanceAfter']), true);
    expect(executed.some((sql) => sql.includes('ADD CONSTRAINT "FK_inventory_movement_stock_location"'))).toBe(false);
    expect(executed.some((sql) => sql.includes('IDX_inventory_movement_stock_location'))).toBe(true);
  });

  it('checks the foreign key against the intended table, not only a global constraint name', async () => {
    const { executed } = await run();
    const lookup = executed.find((sql) => sql.includes('FROM pg_constraint'));
    expect(lookup).toContain("conrelid = 'public.inventory_movement'::regclass");
  });

  it('keeps rollback blocked to protect operational inventory history', async () => {
    await expect(new AddPosStockBalances1799260000000().down()).rejects.toThrow('intentionally non-reversible');
  });
});
