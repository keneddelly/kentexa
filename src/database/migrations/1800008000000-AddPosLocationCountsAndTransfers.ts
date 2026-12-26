import { MigrationInterface, QueryRunner } from 'typeorm';

/** POS Gate C2/C3: auditable location counts and paired stock transfers. */
export class AddPosLocationCountsAndTransfers1800008000000 implements MigrationInterface {
  name = 'AddPosLocationCountsAndTransfers1800008000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.pos_location_stock_count (
        id SERIAL PRIMARY KEY,
        "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id) ON DELETE RESTRICT,
        "stockLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        "operationKey" uuid NOT NULL,
        "payloadHash" char(64) NOT NULL,
        reason varchar(150) NOT NULL,
        "createdByUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_pos_location_stock_count_operation" UNIQUE ("workspaceId","operationKey")
      )
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.pos_location_stock_count_item (
        id SERIAL PRIMARY KEY,
        "countId" integer NOT NULL REFERENCES public.pos_location_stock_count(id) ON DELETE RESTRICT,
        "productId" integer NOT NULL REFERENCES public.product(id) ON DELETE RESTRICT,
        "previousQuantity" integer NOT NULL,
        "countedQuantity" integer NOT NULL,
        delta integer NOT NULL,
        "movementId" integer NULL REFERENCES public.inventory_movement(id) ON DELETE RESTRICT,
        CONSTRAINT "CK_pos_location_stock_count_quantities"
          CHECK ("previousQuantity" >= 0 AND "countedQuantity" >= 0),
        CONSTRAINT "CK_pos_location_stock_count_delta"
          CHECK (delta = "countedQuantity" - "previousQuantity"),
        CONSTRAINT "CK_pos_location_stock_count_movement"
          CHECK ((delta = 0 AND "movementId" IS NULL) OR (delta <> 0 AND "movementId" IS NOT NULL)),
        CONSTRAINT "UQ_pos_location_stock_count_item_product" UNIQUE ("countId","productId"),
        CONSTRAINT "UQ_pos_location_stock_count_item_movement" UNIQUE ("movementId")
      )
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_location_stock_count_location_created"
        ON public.pos_location_stock_count ("stockLocationId","createdAt" DESC)
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS public.pos_stock_transfer (
        id SERIAL PRIMARY KEY,
        "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id) ON DELETE RESTRICT,
        "productId" integer NOT NULL REFERENCES public.product(id) ON DELETE RESTRICT,
        "sourceLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        "destinationLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        quantity integer NOT NULL,
        "operationKey" uuid NOT NULL,
        "payloadHash" char(64) NOT NULL,
        "sourceMovementId" integer NULL REFERENCES public.inventory_movement(id) ON DELETE RESTRICT,
        "destinationMovementId" integer NULL REFERENCES public.inventory_movement(id) ON DELETE RESTRICT,
        "createdByUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_pos_stock_transfer_quantity" CHECK (quantity > 0),
        CONSTRAINT "CK_pos_stock_transfer_locations" CHECK ("sourceLocationId" <> "destinationLocationId"),
        CONSTRAINT "UQ_pos_stock_transfer_operation" UNIQUE ("workspaceId","operationKey"),
        CONSTRAINT "UQ_pos_stock_transfer_source_movement" UNIQUE ("sourceMovementId"),
        CONSTRAINT "UQ_pos_stock_transfer_destination_movement" UNIQUE ("destinationMovementId"),
        CONSTRAINT "CK_pos_stock_transfer_movement_pair"
          CHECK (("sourceMovementId" IS NULL AND "destinationMovementId" IS NULL)
            OR ("sourceMovementId" IS NOT NULL AND "destinationMovementId" IS NOT NULL))
      )
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_stock_transfer_product_created"
        ON public.pos_stock_transfer ("productId","createdAt" DESC)
    `);
  }

  async down(): Promise<void> {
    throw new Error('POS stock count and transfer history are operational inventory records and are intentionally non-reversible.');
  }
}
