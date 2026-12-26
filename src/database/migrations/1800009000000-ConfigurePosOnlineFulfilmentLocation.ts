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
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.pos_product_online_fulfilment_event (
        id SERIAL PRIMARY KEY,
        "productId" integer NOT NULL REFERENCES public.product(id) ON DELETE RESTRICT,
        "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id) ON DELETE RESTRICT,
        "previousLocationId" integer NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        "newLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        "actorUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_product_online_fulfilment_event_product_created"
        ON public.pos_product_online_fulfilment_event ("productId","createdAt" DESC)
    `);
  }

  async down(): Promise<void> {
    throw new Error('Online fulfilment location configuration is operational inventory policy and is intentionally non-reversible.');
  }
}
