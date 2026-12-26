import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Preserve the product unit cost used when a sale item was recorded.
 *
 * Existing rows remain NULL because today's Product.costPrice cannot prove
 * what the cost was when an older sale happened. Reports must mark those
 * historical margins incomplete instead of backfilling guessed values.
 */
export class AddSaleItemCostPriceSnapshot1800011000000 implements MigrationInterface {
  name = 'AddSaleItemCostPriceSnapshot1800011000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE public.sale_item
      ADD COLUMN IF NOT EXISTS "costPriceSnapshot" numeric(12,2) NULL
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE public.sale_item
      DROP COLUMN IF EXISTS "costPriceSnapshot"
    `);
  }
}
