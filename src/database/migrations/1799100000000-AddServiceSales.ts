import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sales on services (owner approved 2026-12-12). Its own table, so service_ad is untouched:
 * real-PostgreSQL tests run against service_ad as migrated. One live sale per service ad.
 * Created only when service_ad exists. Additive; owner rule: never run down() on live.
 */
export class AddServiceSales1799100000000 implements MigrationInterface {
  name = 'AddServiceSales1799100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      DO $$ BEGIN
        IF to_regclass('public.service_ad') IS NOT NULL AND to_regclass('public.service_sale') IS NULL THEN
          CREATE TABLE public.service_sale (
            "serviceAdId" integer PRIMARY KEY REFERENCES public.service_ad(id) ON DELETE CASCADE,
            "salePrice" numeric(10,2) NOT NULL,
            "saleEndsAt" timestamptz NULL,
            "updatedAt" timestamptz NOT NULL DEFAULT now()
          );
        END IF;
      END $$;`);
  }

  public async down(): Promise<void> {
    // Intentionally empty: owner rule, never roll back on live.
  }
}
