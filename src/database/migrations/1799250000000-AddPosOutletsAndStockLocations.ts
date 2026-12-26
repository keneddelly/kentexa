import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * POS foundation: physical outlets and named stock locations.
 *
 * Additive only. Existing sales, Product.stock, and inventory movements are
 * not re-attributed or split by this migration. Per-location stock balances,
 * outlet-aware sale routing, and historical reconciliation are later phases.
 */
export class AddPosOutletsAndStockLocations1799250000000 implements MigrationInterface {
  name = 'AddPosOutletsAndStockLocations1799250000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.pos_outlet (
        id SERIAL PRIMARY KEY,
        "workspaceId" integer NOT NULL,
        name varchar(120) NOT NULL,
        code varchar(32) NOT NULL,
        "isDefault" boolean NOT NULL DEFAULT false,
        status varchar(16) NOT NULL DEFAULT 'active',
        address varchar(200) NULL,
        region varchar(80) NULL,
        district varchar(80) NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_pos_outlet_workspace"
          FOREIGN KEY ("workspaceId") REFERENCES public.operational_workspace(id) ON DELETE RESTRICT,
        CONSTRAINT "CK_pos_outlet_status" CHECK (status IN ('active', 'suspended'))
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_outlet_workspace_code"
        ON public.pos_outlet ("workspaceId", code)
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_outlet_default_per_workspace"
        ON public.pos_outlet ("workspaceId") WHERE "isDefault" = true
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_outlet_workspace_status"
        ON public.pos_outlet ("workspaceId", status)
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.pos_stock_location (
        id SERIAL PRIMARY KEY,
        "outletId" integer NOT NULL,
        name varchar(120) NOT NULL,
        code varchar(32) NOT NULL,
        type varchar(24) NOT NULL DEFAULT 'selling_floor',
        status varchar(16) NOT NULL DEFAULT 'active',
        "isDefault" boolean NOT NULL DEFAULT true,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_pos_stock_location_outlet"
          FOREIGN KEY ("outletId") REFERENCES public.pos_outlet(id) ON DELETE RESTRICT,
        CONSTRAINT "CK_pos_stock_location_type"
          CHECK (type IN ('selling_floor', 'back_store', 'warehouse')),
        CONSTRAINT "CK_pos_stock_location_status" CHECK (status IN ('active', 'suspended'))
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_location_outlet_code"
        ON public.pos_stock_location ("outletId", code)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_stock_location_outlet_status"
        ON public.pos_stock_location ("outletId", status)
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      'POS outlet and stock-location foundation is intentionally non-reversible. ' +
      'Do not drop operational location records through migration rollback.',
    );
  }
}
