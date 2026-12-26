import { MigrationInterface, QueryRunner } from 'typeorm';

/** Durable retry identity for legacy POS stock receipts. */
export class AddPosStockReceiptIdempotency1800017000000 implements MigrationInterface {
  name = 'AddPosStockReceiptIdempotency1800017000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE public.pos_stock_receipt
        ADD COLUMN IF NOT EXISTS "operationKey" uuid NULL,
        ADD COLUMN IF NOT EXISTS "payloadHash" char(64) NULL
    `);
    const [constraint] = await q.query(`
      SELECT 1 FROM pg_constraint
       WHERE conname='CK_pos_stock_receipt_operation_pair'
         AND conrelid='public.pos_stock_receipt'::regclass
    `);
    if (!constraint) {
      await q.query(`
        ALTER TABLE public.pos_stock_receipt
          ADD CONSTRAINT "CK_pos_stock_receipt_operation_pair"
          CHECK (("operationKey" IS NULL AND "payloadHash" IS NULL)
            OR ("operationKey" IS NOT NULL AND "payloadHash" ~ '^[0-9a-f]{64}$'))
      `);
    }
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_receipt_operation_workspace"
        ON public.pos_stock_receipt ("sellerId","workspaceId","operationKey")
        WHERE "workspaceId" IS NOT NULL AND "operationKey" IS NOT NULL
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_stock_receipt_operation_legacy"
        ON public.pos_stock_receipt ("sellerId","operationKey")
        WHERE "workspaceId" IS NULL AND "operationKey" IS NOT NULL
    `);
  }

  async down(): Promise<void> {
    throw new Error('POS stock receipt retry identity is operational inventory and supplier-debt history and is intentionally non-reversible.');
  }
}
