import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Durable marketplace checkout request identity and per-line outcomes.
 * Additive only: existing checkout/order behaviour is not switched by this migration.
 */
export class AddDurableCheckoutRequests1800004000000 implements MigrationInterface {
  name = 'AddDurableCheckoutRequests1800004000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.checkout_request (
        id SERIAL PRIMARY KEY,
        "buyerId" integer NOT NULL,
        "checkoutKey" varchar(64) NOT NULL,
        "payloadHash" varchar(64) NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'processing',
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_checkout_request_buyer"
          FOREIGN KEY ("buyerId") REFERENCES public.user(id) ON DELETE RESTRICT,
        CONSTRAINT "CK_checkout_request_status"
          CHECK (status IN ('processing', 'partial', 'completed')),
        CONSTRAINT "CK_checkout_request_key_nonempty"
          CHECK (length(btrim("checkoutKey")) > 0),
        CONSTRAINT "CK_checkout_request_hash"
          CHECK ("payloadHash" ~ '^[0-9a-f]{64}$')
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_checkout_request_buyer_key"
        ON public.checkout_request ("buyerId", "checkoutKey")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_checkout_request_status_updated"
        ON public.checkout_request (status, "updatedAt")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.checkout_request_line (
        id SERIAL PRIMARY KEY,
        "checkoutRequestId" integer NOT NULL,
        "lineIndex" integer NOT NULL,
        "lineHash" varchar(64) NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'pending',
        "claimToken" varchar(32) NULL,
        "orderId" integer NULL,
        "errorCode" varchar(64) NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_checkout_request_line_request"
          FOREIGN KEY ("checkoutRequestId") REFERENCES public.checkout_request(id) ON DELETE RESTRICT,
        CONSTRAINT "FK_checkout_request_line_order"
          FOREIGN KEY ("orderId") REFERENCES public."order"(id) ON DELETE RESTRICT,
        CONSTRAINT "CK_checkout_request_line_index" CHECK ("lineIndex" >= 0),
        CONSTRAINT "CK_checkout_request_line_hash"
          CHECK ("lineHash" ~ '^[0-9a-f]{64}$'),
        CONSTRAINT "CK_checkout_request_line_status"
          CHECK (
            (status = 'pending' AND "claimToken" IS NULL AND "orderId" IS NULL AND "errorCode" IS NULL)
            OR (status = 'processing' AND "claimToken" IS NOT NULL AND "orderId" IS NULL AND "errorCode" IS NULL)
            OR (status = 'created' AND "claimToken" IS NULL AND "orderId" IS NOT NULL AND "errorCode" IS NULL)
            OR (status = 'failed' AND "claimToken" IS NULL AND "orderId" IS NULL AND "errorCode" IS NOT NULL)
          )
      )
    `);
    // Also upgrades an earlier pre-release copy of this additive table safely.
    await queryRunner.query(`
      ALTER TABLE public.checkout_request_line
        ADD COLUMN IF NOT EXISTS "claimToken" varchar(32) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE public.checkout_request_line
        DROP CONSTRAINT IF EXISTS "CK_checkout_request_line_status"
    `);
    await queryRunner.query(`
      ALTER TABLE public.checkout_request_line
        ADD CONSTRAINT "CK_checkout_request_line_status"
        CHECK (
          (status = 'pending' AND "claimToken" IS NULL AND "orderId" IS NULL AND "errorCode" IS NULL)
          OR (status = 'processing' AND "claimToken" IS NOT NULL AND "orderId" IS NULL AND "errorCode" IS NULL)
          OR (status = 'created' AND "claimToken" IS NULL AND "orderId" IS NOT NULL AND "errorCode" IS NULL)
          OR (status = 'failed' AND "claimToken" IS NULL AND "orderId" IS NULL AND "errorCode" IS NOT NULL)
        )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_checkout_request_line_index"
        ON public.checkout_request_line ("checkoutRequestId", "lineIndex")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_checkout_request_line_status"
        ON public.checkout_request_line (status, "updatedAt")
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      'Durable checkout idempotency records are operational history and are intentionally non-reversible.',
    );
  }
}
