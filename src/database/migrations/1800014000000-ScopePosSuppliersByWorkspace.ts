import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A supplier belongs to a seller workspace. Keep legacy null-workspace
 * suppliers isolated from workspace suppliers, while allowing the same
 * supplier name to exist independently in two workspaces owned by one seller.
 */
export class ScopePosSuppliersByWorkspace1800014000000 implements MigrationInterface {
  name = 'ScopePosSuppliersByWorkspace1800014000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS public."UQ_pos_supplier_name"`);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_supplier_legacy_name"
        ON public.pos_supplier ("sellerId", lower(name))
        WHERE "workspaceId" IS NULL
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_supplier_workspace_name"
        ON public.pos_supplier ("sellerId", "workspaceId", lower(name))
        WHERE "workspaceId" IS NOT NULL
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      'Supplier workspace isolation is not safely reversible: separate workspaces may now contain the same supplier name.',
    );
  }
}
