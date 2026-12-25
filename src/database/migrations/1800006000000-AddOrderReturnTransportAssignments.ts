import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Dedicated reverse-carrier assignment records. Outbound transport assignments
 * are intentionally untouched because their custody direction and hub gates differ.
 */
export class AddOrderReturnTransportAssignments1800006000000 implements MigrationInterface {
  name = 'AddOrderReturnTransportAssignments1800006000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.order_return_transport_assignment (
        id SERIAL PRIMARY KEY,
        "returnId" integer NOT NULL REFERENCES public.order_return(id) ON DELETE RESTRICT,
        "providerId" integer NOT NULL REFERENCES public.transport_provider(id) ON DELETE RESTRICT,
        "hubId" integer NULL REFERENCES public.super_agent(id) ON DELETE RESTRICT,
        "assignedByUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        status varchar(24) NOT NULL DEFAULT 'offered',
        "collectionEvidenceRef" varchar(2048) NULL,
        "deliveryEvidenceRef" varchar(2048) NULL,
        "acceptedAt" timestamptz NULL,
        "collectedAt" timestamptz NULL,
        "deliveredAt" timestamptz NULL,
        "cancelledByUserId" integer NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "cancelledAt" timestamptz NULL,
        note text NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_order_return_transport_status" CHECK
          (status IN ('offered','accepted','declined','collected','in_transit','delivered','cancelled'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_order_return_transport_return"
      ON public.order_return_transport_assignment ("returnId", "createdAt")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_order_return_transport_active"
      ON public.order_return_transport_assignment ("returnId")
      WHERE status IN ('offered','accepted','collected','in_transit')
    `);
    await queryRunner.query(`
      ALTER TABLE public.order_return_custody_event
      ADD COLUMN IF NOT EXISTS "returnTransportAssignmentId" integer NULL
      REFERENCES public.order_return_transport_assignment(id) ON DELETE RESTRICT
    `);
  }

  async down(): Promise<void> {
    throw new Error('Reverse carrier assignments are operational custody history and are intentionally non-reversible.');
  }
}
