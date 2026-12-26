import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Preserve product unit cost at order creation for margin reporting.
 * Existing orders remain NULL: current product cost is not a reliable
 * reconstruction of historical acquisition cost.
 */
export class AddOrderCostPriceSnapshot1800012000000 implements MigrationInterface {
  name = 'AddOrderCostPriceSnapshot1800012000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE public."order"
      ADD COLUMN IF NOT EXISTS "costPriceSnapshot" numeric(12,2) NULL
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE public."order"
      DROP COLUMN IF EXISTS "costPriceSnapshot"
    `);
  }
}
