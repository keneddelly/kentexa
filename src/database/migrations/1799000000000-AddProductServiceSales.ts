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
    await q.query(`ALTER TABLE public.product ADD COLUMN IF NOT EXISTS "salePrice" numeric(10,2) NULL`);
    await q.query(`ALTER TABLE public.product ADD COLUMN IF NOT EXISTS "saleEndsAt" timestamptz NULL`);
    await q.query(`ALTER TABLE public.service_ad ADD COLUMN IF NOT EXISTS "salePrice" numeric(10,2) NULL`);
    await q.query(`ALTER TABLE public.service_ad ADD COLUMN IF NOT EXISTS "saleEndsAt" timestamptz NULL`);
  }

  public async down(): Promise<void> {
    // Intentionally empty: owner rule, never roll back on live.
  }
}
