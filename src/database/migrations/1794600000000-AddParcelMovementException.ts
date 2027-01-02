import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Durable operational reports for parcels released by a carrier but not yet
 * independently received by the destination Super Agent. These reports do
 * not mutate parcel custody or assignment state.
 */
export class AddParcelMovementException1794600000000 implements MigrationInterface {
  name = 'AddParcelMovementException1794600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE public.parcel_movement_exception (
        id SERIAL PRIMARY KEY,
        "assignmentId" integer NOT NULL REFERENCES public.parcel_run_assignment(id) ON DELETE RESTRICT,
        "parcelId" integer NOT NULL REFERENCES public.parcel(id) ON DELETE RESTRICT,
        "runId" integer NOT NULL REFERENCES public.transport_run(id) ON DELETE RESTRICT,
        "superAgentId" integer NOT NULL REFERENCES public.super_agent(id) ON DELETE RESTRICT,
        "reportedByUserId" integer NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        kind varchar(32) NOT NULL CHECK (kind IN ('missing', 'damaged', 'wrong_office', 'other')),
        description text NOT NULL CHECK (length(trim(description)) BETWEEN 3 AND 4000),
        status varchar(20) NOT NULL DEFAULT 'open'
          CHECK (status IN ('open', 'investigating', 'resolved', 'closed')),
        "resolutionNote" text NULL,
        "resolvedByUserId" integer NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
        "resolvedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_parcel_movement_exception_office_status"
      ON public.parcel_movement_exception ("superAgentId", status, "createdAt" DESC)`);
    await queryRunner.query(`CREATE INDEX "IDX_parcel_movement_exception_parcel"
      ON public.parcel_movement_exception ("parcelId", "createdAt" DESC)`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_parcel_movement_exception_open_assignment"
      ON public.parcel_movement_exception ("assignmentId")
      WHERE status IN ('open', 'investigating')`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`LOCK TABLE public.parcel_movement_exception IN ACCESS EXCLUSIVE MODE`);
    const rows: { exists: boolean }[] = await queryRunner.query(`
      SELECT EXISTS (SELECT 1 FROM public.parcel_movement_exception) AS "exists"`);
    if (rows[0]?.exists) {
      throw new Error('Cannot drop parcel movement exception evidence while reports exist');
    }
    await queryRunner.query('DROP TABLE IF EXISTS public.parcel_movement_exception');
  }
}