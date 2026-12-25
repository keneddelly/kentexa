import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the per-location stock ledger structures without changing live stock.
 * No balances are backfilled: existing Product.stock stays authoritative
 * until an explicit, audited outlet bootstrap/reconciliation is implemented.
 */
export class AddPosStockBalances1799260000000 implements MigrationInterface {
  name = 'AddPosStockBalances1799260000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.pos_stock_balance (
        id SERIAL PRIMARY KEY,
        "productId" integer NOT NULL,
        "stockLocationId" integer NOT NULL,
        quantity integer NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_pos_stock_balance_product"
          FOREIGN KEY ("productId") REFERENCES public.product(id) ON DELETE CASCADE,
        CONSTRAINT "FK_pos_stock_balance_location"
          FOREIGN KEY ("stockLocationId") REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        CONSTRAINT "CK_pos_stock_balance_quantity" CHECK (quantity >= 0)
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_balance_product_location"
        ON public.pos_stock_balance ("productId", "stockLocationId")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_stock_balance_location"
        ON public.pos_stock_balance ("stockLocationId")
    `);

    // Check each column independently. A partially provisioned schema may
    // already have one column but not the other (e.g. after a manual repair).
    const movementHasLocation = await queryRunner.hasColumn('inventory_movement', 'stockLocationId');
    if (!movementHasLocation) {
      await queryRunner.query(`
        ALTER TABLE public.inventory_movement
          ADD COLUMN "stockLocationId" integer NULL
      `);
    }
    const movementHasLocationBalance = await queryRunner.hasColumn('inventory_movement', 'locationBalanceAfter');
    if (!movementHasLocationBalance) {
      await queryRunner.query(`
        ALTER TABLE public.inventory_movement
          ADD COLUMN "locationBalanceAfter" integer NULL
      `);
    }
    const fk = await queryRunner.query(
      `SELECT 1 FROM pg_constraint
       WHERE conname = 'FK_inventory_movement_stock_location'
         AND conrelid = 'public.inventory_movement'::regclass`,
    );
    if (!fk.length) {
      await queryRunner.query(`
        ALTER TABLE public.inventory_movement
          ADD CONSTRAINT "FK_inventory_movement_stock_location"
          FOREIGN KEY ("stockLocationId") REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT
      `);
    }
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inventory_movement_stock_location"
        ON public.inventory_movement ("stockLocationId", "createdAt")
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      'POS stock balance ledger is intentionally non-reversible. ' +
      'Do not drop operational inventory history through migration rollback.',
    );
  }
}
