import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sales (offers) on products and services, extending the classified flash-sale model.
 * salePrice = the price the customer pays while the sale runs; saleEndsAt = optional end.
 * The regular price stays in displayPrice / basePrice, untouched. Additive only.
 * Owner rule: never run down() on live.
 */
export class AddProductServiceSales1799000000000 implements MigrationInterface {
  name = 'AddProductServiceSales1799000000000';

  public async up(q: QueryRunner): Promise<void> {
    // The product and service_ad tables come from the baseline/sync, not from migrations, so each
    // ALTER is guarded: a database without the table is skipped, never failed.
    await this.addIfTable(q, 'product', 'salePrice', 'numeric(10,2) NULL');
    await this.addIfTable(q, 'product', 'saleEndsAt', 'timestamptz NULL');
    await this.addIfTable(q, 'service_ad', 'salePrice', 'numeric(10,2) NULL');
    await this.addIfTable(q, 'service_ad', 'saleEndsAt', 'timestamptz NULL');
  }

  private async addIfTable(q: QueryRunner, table: string, column: string, type: string): Promise<void> {
    await q.query(`
      DO $$ BEGIN
        IF to_regclass('public.${table}') IS NOT NULL THEN
          ALTER TABLE public.${table} ADD COLUMN IF NOT EXISTS "${column}" ${type};
        END IF;
      END $$;`);
  }

  public async down(): Promise<void> {
    // Intentionally empty: owner rule, never roll back on live.
  }
}
