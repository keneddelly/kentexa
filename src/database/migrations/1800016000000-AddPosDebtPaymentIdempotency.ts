import { MigrationInterface, QueryRunner } from 'typeorm';

/** Durable idempotency keys for POS customer and supplier debt payments. */
export class AddPosDebtPaymentIdempotency1800016000000 implements MigrationInterface {
  name = 'AddPosDebtPaymentIdempotency1800016000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.pos_debt_payment_operation (
        id SERIAL PRIMARY KEY,
        "sellerId" integer NOT NULL,
        "workspaceId" integer NULL,
        kind varchar(10) NOT NULL,
        "operationKey" uuid NOT NULL,
        "payloadHash" char(64) NOT NULL,
        result jsonb NULL,
        "createdByUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_pos_debt_payment_operation_kind" CHECK (kind IN ('customer','supplier')),
        CONSTRAINT "CK_pos_debt_payment_operation_hash" CHECK ("payloadHash" ~ '^[0-9a-f]{64}$'),
        CONSTRAINT "UQ_pos_debt_payment_operation_scope" UNIQUE ("sellerId","workspaceId",kind,"operationKey")
      )
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_debt_payment_operation_created"
        ON public.pos_debt_payment_operation ("sellerId","createdAt" DESC)
    `);
  }

  async down(): Promise<void> {
    throw new Error('POS debt payment idempotency history is operational financial history and is intentionally non-reversible.');
  }
}
