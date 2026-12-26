import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive return-domain foundation. No existing order, parcel, payment or
 * inventory rows are rewritten. Stock disposition is deliberately pending
 * until seller inspection is recorded by the return workflow.
 */
export class AddOrderReturnLifecycle1800005000000 implements MigrationInterface {
  name = 'AddOrderReturnLifecycle1800005000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.order_return (
        id SERIAL PRIMARY KEY,
        "orderId" integer NOT NULL REFERENCES public."order"(id) ON DELETE RESTRICT,
        "parcelId" integer NULL REFERENCES public.parcel(id) ON DELETE SET NULL,
        "buyerId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "sellerId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "requestKey" uuid NOT NULL,
        reason varchar(500) NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'requested',
        "reviewApproved" boolean NOT NULL DEFAULT false,
        "reviewedByUserId" integer NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "reviewedAt" timestamptz NULL,
        "reviewNote" text NULL,
        "receivedByUserId" integer NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "receivedAt" timestamptz NULL,
        "inspectedByUserId" integer NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "inspectedAt" timestamptz NULL,
        "inspectionNote" text NULL,
        "closedByUserId" integer NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "closedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_order_return_status" CHECK (status IN
          ('requested','approved','rejected','in_transit','received','inspected','closed')),
        CONSTRAINT "CK_order_return_reason" CHECK (length(btrim(reason)) > 0)
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_order_return_request_key"
      ON public.order_return ("buyerId", "requestKey")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_order_return_order_status"
      ON public.order_return ("orderId", status)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.order_return_item (
        id SERIAL PRIMARY KEY,
        "returnId" integer NOT NULL REFERENCES public.order_return(id) ON DELETE RESTRICT,
        "productId" integer NOT NULL REFERENCES public.product(id) ON DELETE RESTRICT,
        quantity integer NOT NULL,
        "originalStockLocationId" integer NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        disposition varchar(24) NOT NULL DEFAULT 'pending',
        "inspectionNote" text NULL,
        "inventoryMovementId" integer NULL REFERENCES public.inventory_movement(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_order_return_item_quantity" CHECK (quantity > 0),
        CONSTRAINT "CK_order_return_item_disposition" CHECK
          (disposition IN ('pending','restock','quarantine','missing')),
        CONSTRAINT "CK_order_return_item_movement" CHECK
          ((disposition = 'restock' AND "inventoryMovementId" IS NOT NULL)
           OR (disposition <> 'restock' AND "inventoryMovementId" IS NULL))
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_order_return_item_return_product"
      ON public.order_return_item ("returnId", "productId")
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.order_return_custody_event (
        id SERIAL PRIMARY KEY,
        "returnId" integer NOT NULL REFERENCES public.order_return(id) ON DELETE RESTRICT,
        "eventKind" varchar(48) NOT NULL,
        "operationKey" varchar(128) NOT NULL,
        "fromCustodianType" varchar(24) NULL,
        "fromCustodianId" integer NULL,
        "toCustodianType" varchar(24) NULL,
        "toCustodianId" integer NULL,
        "actorUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "actorRoleType" varchar(32) NOT NULL,
        "hubId" integer NULL REFERENCES public.super_agent(id) ON DELETE RESTRICT,
        "transportAssignmentId" integer NULL REFERENCES public.transport_assignment(id) ON DELETE RESTRICT,
        "evidenceRef" varchar(2048) NULL,
        note text NULL,
        "recordedAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_order_return_custody_operation"
      ON public.order_return_custody_event ("returnId", "operationKey")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_order_return_custody_recorded"
      ON public.order_return_custody_event ("returnId", "recordedAt")
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      'Order return and custody records are operational history and are intentionally non-reversible.',
    );
  }
}
