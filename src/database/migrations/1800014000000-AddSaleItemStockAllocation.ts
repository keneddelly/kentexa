import { MigrationInterface, QueryRunner } from 'typeorm';

/** POS Gate E: immutable stock allocation and reversal fields on each sale item. */
export class AddSaleItemStockAllocation1800014000000 implements MigrationInterface {
  name = 'AddSaleItemStockAllocation1800014000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE public.sale_item
        ADD COLUMN IF NOT EXISTS "stockMode" varchar(24) NOT NULL DEFAULT 'legacy_shared',
        ADD COLUMN IF NOT EXISTS "stockLocationId" integer NULL,
        ADD COLUMN IF NOT EXISTS "deductionMovementId" integer NULL,
        ADD COLUMN IF NOT EXISTS "reversalMovementId" integer NULL,
        ADD COLUMN IF NOT EXISTS "stockReversedAt" timestamptz NULL,
        ADD COLUMN IF NOT EXISTS "stockDeductedQuantity" integer NULL
    `);
    const constraints = [
      ['FK_sale_item_stock_location', `FOREIGN KEY ("stockLocationId") REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT`],
      ['FK_sale_item_deduction_movement', `FOREIGN KEY ("deductionMovementId") REFERENCES public.inventory_movement(id) ON DELETE RESTRICT`],
      ['FK_sale_item_reversal_movement', `FOREIGN KEY ("reversalMovementId") REFERENCES public.inventory_movement(id) ON DELETE RESTRICT`],
      ['CK_sale_item_stock_deducted_quantity', `CHECK ("stockDeductedQuantity" IS NULL OR "stockDeductedQuantity" >= 0)`],
      ['CK_sale_item_stock_mode', `CHECK ("stockMode" IN ('legacy_shared','location_managed'))`],
      ['CK_sale_item_stock_location_mode', `CHECK (("stockMode"='legacy_shared' AND "stockLocationId" IS NULL) OR ("stockMode"='location_managed' AND "stockLocationId" IS NOT NULL))`],
      ['CK_sale_item_stock_reversal_pair', `CHECK (("reversalMovementId" IS NULL AND "stockReversedAt" IS NULL) OR ("reversalMovementId" IS NOT NULL AND "stockReversedAt" IS NOT NULL))`],
    ];
    for (const [name, definition] of constraints) {
      const [exists] = await q.query(`
        SELECT 1 FROM pg_constraint
         WHERE conname=$1 AND conrelid='public.sale_item'::regclass
      `, [name]);
      if (!exists) {
        await q.query(`ALTER TABLE public.sale_item ADD CONSTRAINT "${name}" ${definition}`);
      }
    }
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_sale_item_deduction_movement"
        ON public.sale_item ("deductionMovementId") WHERE "deductionMovementId" IS NOT NULL
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_sale_item_reversal_movement"
        ON public.sale_item ("reversalMovementId") WHERE "reversalMovementId" IS NOT NULL
    `);
  }

  async down(): Promise<void> {
    throw new Error('Sale-item stock allocation and reversal history are operational inventory records and are intentionally non-reversible.');
  }
}
