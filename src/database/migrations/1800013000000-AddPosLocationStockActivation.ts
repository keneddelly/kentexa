import { MigrationInterface, QueryRunner } from 'typeorm';

/** Durable audit trail for the explicit POS location-stock activation gate. */
export class AddPosLocationStockActivation1800013000000 implements MigrationInterface {
  name = 'AddPosLocationStockActivation1800013000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.pos_product_stock_activation_event (
        id SERIAL PRIMARY KEY,
        "productId" integer NOT NULL REFERENCES public.product(id) ON DELETE RESTRICT,
        "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id) ON DELETE RESTRICT,
        "operationKey" uuid NOT NULL,
        "stockSnapshot" integer NOT NULL,
        "onlineFulfilmentLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        "actorUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_pos_product_stock_activation_snapshot" CHECK ("stockSnapshot" >= 0)
      )
    `);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_product_stock_activation_operation" ON public.pos_product_stock_activation_event ("productId", "operationKey")`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_product_stock_activation_once" ON public.pos_product_stock_activation_event ("productId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pos_product_stock_activation_workspace_created" ON public.pos_product_stock_activation_event ("workspaceId", "createdAt" DESC)`);
  }

  async down(): Promise<void> {
    throw new Error('POS location activation history is an operational audit record and is intentionally non-reversible.');
  }
}
