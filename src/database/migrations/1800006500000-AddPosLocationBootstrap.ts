import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * POS Gate B: prepare explicit product/workspace stock-location configuration.
 *
 * A prepared configuration is intentionally NOT an active stock authority.
 * Existing Product.stock flows continue unchanged until location-aware
 * receiving, counting, transfers, online fulfilment and POS sale paths are
 * proven and separately enabled.
 */
export class AddPosLocationBootstrap1800006500000 implements MigrationInterface {
  name = 'AddPosLocationBootstrap1800006500000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.pos_product_stock_configuration (
        "productId" integer PRIMARY KEY REFERENCES public.product(id) ON DELETE RESTRICT,
        "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id) ON DELETE RESTRICT,
        status varchar(16) NOT NULL DEFAULT 'prepared',
        "sourceStockSnapshot" integer NOT NULL,
        "preparedByUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "preparedAt" timestamptz NOT NULL DEFAULT now(),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_pos_product_stock_configuration_status"
          CHECK (status IN ('prepared','active','suspended')),
        CONSTRAINT "CK_pos_product_stock_configuration_snapshot"
          CHECK ("sourceStockSnapshot" >= 0)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_product_stock_configuration_workspace_status"
        ON public.pos_product_stock_configuration ("workspaceId", status)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.pos_stock_reconciliation_event (
        id SERIAL PRIMARY KEY,
        "productId" integer NOT NULL REFERENCES public.product(id) ON DELETE RESTRICT,
        "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id) ON DELETE RESTRICT,
        "operationKey" uuid NOT NULL,
        "eventType" varchar(16) NOT NULL,
        "stockLocationId" integer NULL REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        "productStock" integer NOT NULL,
        "locationTotal" integer NOT NULL,
        "invalidLocationCount" integer NOT NULL DEFAULT 0,
        delta integer NOT NULL,
        outcome varchar(16) NOT NULL,
        "actorUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_pos_stock_reconciliation_event_type"
          CHECK ("eventType" IN ('bootstrap','reconcile')),
        CONSTRAINT "CK_pos_stock_reconciliation_outcome"
          CHECK (outcome IN ('bootstrapped','balanced','mismatch')),
        CONSTRAINT "CK_pos_stock_reconciliation_quantities"
          CHECK ("productStock" >= 0 AND "locationTotal" >= 0 AND "invalidLocationCount" >= 0)
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_reconciliation_operation"
        ON public.pos_stock_reconciliation_event ("productId", "operationKey")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_stock_reconciliation_product_created"
        ON public.pos_stock_reconciliation_event ("productId", "createdAt" DESC)
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_reconciliation_single_bootstrap"
        ON public.pos_stock_reconciliation_event ("productId")
        WHERE "eventType" = 'bootstrap'
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      'POS stock bootstrap and reconciliation history are operational audit records and are intentionally non-reversible.',
    );
  }
}
