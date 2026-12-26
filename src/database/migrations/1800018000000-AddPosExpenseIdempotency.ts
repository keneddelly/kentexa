import { MigrationInterface, QueryRunner } from 'typeorm';

/** Durable retry identity for POS cash and mobile expenses. */
export class AddPosExpenseIdempotency1800018000000 implements MigrationInterface {
  name = 'AddPosExpenseIdempotency1800018000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE public.pos_expense
        ADD COLUMN IF NOT EXISTS "operationKey" uuid NULL,
        ADD COLUMN IF NOT EXISTS "payloadHash" char(64) NULL
    `);
    const [constraint] = await q.query(`
      SELECT 1 FROM pg_constraint
       WHERE conname='CK_pos_expense_operation_pair'
         AND conrelid='public.pos_expense'::regclass
    `);
    if (!constraint) {
      await q.query(`
        ALTER TABLE public.pos_expense
          ADD CONSTRAINT "CK_pos_expense_operation_pair"
          CHECK (("operationKey" IS NULL AND "payloadHash" IS NULL)
            OR ("operationKey" IS NOT NULL AND "payloadHash" ~ '^[0-9a-f]{64}$'))
      `);
    }
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_expense_operation_workspace"
        ON public.pos_expense ("sellerId","workspaceId","operationKey")
        WHERE "workspaceId" IS NOT NULL AND "operationKey" IS NOT NULL
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_expense_operation_legacy"
        ON public.pos_expense ("sellerId","operationKey")
        WHERE "workspaceId" IS NULL AND "operationKey" IS NOT NULL
    `);
  }

  async down(): Promise<void> {
    throw new Error('POS expense idempotency is operational cash-drawer history and is intentionally non-reversible.');
  }
}
