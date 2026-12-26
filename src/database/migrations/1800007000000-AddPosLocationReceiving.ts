import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * POS Gate C1: transactional, location-scoped stock receiving.
 * Existing global POS receipts remain untouched. This ledger is used only
 * for products explicitly activated by the later controlled rollout gate.
 */
export class AddPosLocationReceiving1800007000000 implements MigrationInterface {
  name = 'AddPosLocationReceiving1800007000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.pos_location_stock_receipt (
        id SERIAL PRIMARY KEY,
        "sellerId" integer NOT NULL,
        "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id) ON DELETE RESTRICT,
        "supplierId" integer NULL REFERENCES public.pos_supplier(id) ON DELETE RESTRICT,
        "stockLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        "operationKey" uuid NOT NULL,
        "payloadHash" char(64) NOT NULL,
        total numeric(14,2) NOT NULL DEFAULT 0,
        unpaid boolean NOT NULL DEFAULT false,
        note varchar(200) NULL,
        "createdByUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_pos_location_stock_receipt_total" CHECK (total >= 0),
        CONSTRAINT "UQ_pos_location_stock_receipt_operation" UNIQUE ("workspaceId","operationKey")
      )
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.pos_location_stock_receipt_item (
        id SERIAL PRIMARY KEY,
        "receiptId" integer NOT NULL REFERENCES public.pos_location_stock_receipt(id) ON DELETE RESTRICT,
        "productId" integer NOT NULL REFERENCES public.product(id) ON DELETE RESTRICT,
        quantity integer NOT NULL,
        "unitCost" numeric(14,2) NOT NULL DEFAULT 0,
        "movementId" integer NOT NULL REFERENCES public.inventory_movement(id) ON DELETE RESTRICT,
        CONSTRAINT "CK_pos_location_stock_receipt_item_quantity" CHECK (quantity > 0),
        CONSTRAINT "CK_pos_location_stock_receipt_item_cost" CHECK ("unitCost" >= 0),
        CONSTRAINT "UQ_pos_location_stock_receipt_item_product" UNIQUE ("receiptId","productId"),
        CONSTRAINT "UQ_pos_location_stock_receipt_item_movement" UNIQUE ("movementId")
      )
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_location_stock_receipt_location_created"
        ON public.pos_location_stock_receipt ("stockLocationId","createdAt" DESC)
    `);
  }

  async down(): Promise<void> {
    throw new Error('POS location receiving records are operational inventory history and are intentionally non-reversible.');
  }
}
