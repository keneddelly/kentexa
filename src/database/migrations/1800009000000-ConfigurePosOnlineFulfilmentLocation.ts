import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * POS Gate D: explicit online-fulfilment location selection for an activated
 * location-managed product. Prepared products remain on legacy shared stock.
 */
export class ConfigurePosOnlineFulfilmentLocation1800009000000 implements MigrationInterface {
  name = 'ConfigurePosOnlineFulfilmentLocation1800009000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE public.pos_product_stock_configuration
        ADD COLUMN IF NOT EXISTS "onlineFulfilmentLocationId" integer NULL
    `);
    const fk = await q.query(`
      SELECT 1 FROM pg_constraint
       WHERE conname='FK_pos_product_stock_configuration_online_location'
         AND conrelid='public.pos_product_stock_configuration'::regclass
    `);
    if (!fk.length) {
      await q.query(`
        ALTER TABLE public.pos_product_stock_configuration
          ADD CONSTRAINT "FK_pos_product_stock_configuration_online_location"
          FOREIGN KEY ("onlineFulfilmentLocationId")
          REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT
      `);
    }
    await q.query(`
      ALTER TABLE public.pos_product_stock_configuration
        DROP CONSTRAINT IF EXISTS "CK_pos_product_stock_configuration_online_location"
    `);
    await q.query(`
      ALTER TABLE public.pos_product_stock_configuration
        ADD CONSTRAINT "CK_pos_product_stock_configuration_online_location"
        CHECK (status <> 'active' OR "onlineFulfilmentLocationId" IS NOT NULL)
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_product_stock_configuration_online_location"
        ON public.pos_product_stock_configuration ("onlineFulfilmentLocationId")
    `);
  }

  async down(): Promise<void> {
    throw new Error('Online fulfilment location configuration is operational inventory policy and is intentionally non-reversible.');
  }
}
