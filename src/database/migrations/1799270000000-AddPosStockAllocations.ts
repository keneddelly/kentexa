import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Durable order-line stock allocation and one-time reversal identity.
 * Additive schema only; no existing orders or movements are backfilled.
 */
export class AddPosStockAllocations1799270000000 implements MigrationInterface {
  name = 'AddPosStockAllocations1799270000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.pos_stock_allocation (
        id SERIAL PRIMARY KEY,
        "orderId" integer NOT NULL,
        "productId" integer NOT NULL,
        "stockMode" varchar(24) NOT NULL,
        "stockLocationId" integer NULL,
        quantity integer NOT NULL,
        "deductionMovementId" integer NOT NULL,
        "reversalMovementId" integer NULL,
        status varchar(24) NOT NULL DEFAULT 'active',
        "reversedAt" timestamptz NULL,
        "reversalError" text NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_pos_stock_allocation_order"
          FOREIGN KEY ("orderId") REFERENCES public."order"(id) ON DELETE RESTRICT,
        CONSTRAINT "FK_pos_stock_allocation_product"
          FOREIGN KEY ("productId") REFERENCES public.product(id) ON DELETE RESTRICT,
        CONSTRAINT "FK_pos_stock_allocation_location"
          FOREIGN KEY ("stockLocationId") REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT,
        CONSTRAINT "FK_pos_stock_allocation_deduction_movement"
          FOREIGN KEY ("deductionMovementId") REFERENCES public.inventory_movement(id) ON DELETE RESTRICT,
        CONSTRAINT "FK_pos_stock_allocation_reversal_movement"
          FOREIGN KEY ("reversalMovementId") REFERENCES public.inventory_movement(id) ON DELETE RESTRICT,
        CONSTRAINT "CK_pos_stock_allocation_mode"
          CHECK ("stockMode" IN ('legacy_shared', 'location_managed')),
        CONSTRAINT "CK_pos_stock_allocation_location_mode"
          CHECK (
            ("stockMode" = 'legacy_shared' AND "stockLocationId" IS NULL)
            OR ("stockMode" = 'location_managed' AND "stockLocationId" IS NOT NULL)
          ),
        CONSTRAINT "CK_pos_stock_allocation_quantity" CHECK (quantity > 0),
        CONSTRAINT "CK_pos_stock_allocation_status"
          CHECK (status IN ('active', 'reversal_pending', 'reversed')),
        CONSTRAINT "CK_pos_stock_allocation_reversal_state"
          CHECK (
            (status = 'reversed' AND "reversalMovementId" IS NOT NULL AND "reversedAt" IS NOT NULL)
            OR
            (status <> 'reversed' AND "reversalMovementId" IS NULL AND "reversedAt" IS NULL)
          )
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_allocation_order_product"
        ON public.pos_stock_allocation ("orderId", "productId")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_allocation_deduction_movement"
        ON public.pos_stock_allocation ("deductionMovementId")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_allocation_reversal_movement"
        ON public.pos_stock_allocation ("reversalMovementId")
        WHERE "reversalMovementId" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_stock_allocation_location_status"
        ON public.pos_stock_allocation ("stockLocationId", status)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_stock_allocation_product_status"
        ON public.pos_stock_allocation ("productId", status)
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      'POS stock allocation history is intentionally non-reversible. ' +
      'Do not drop operational allocation records through migration rollback.',
    );
  }
}
