import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * POS financial foundation phase 1: preserve the unit cost that was known
 * when each sale line was created. Historical rows deliberately remain NULL:
 * today's product cost is not reliable evidence of historical acquisition cost.
 */
export class AddSaleItemUnitCostSnapshot1799150000000 implements MigrationInterface {
  name = 'AddSaleItemUnitCostSnapshot1799150000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE public.sale_item
      ADD COLUMN IF NOT EXISTS "unitCostSnapshot" numeric(12,2) NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Additive production financial history must not be destructively rolled back.
    throw new Error('Refusing to drop sale-time cost snapshots; use a forward migration.');
  }
}
