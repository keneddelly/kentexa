import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records the physically holding office for wrong-office parcel reports.
 * This is a report destination only: it does not itself transfer custody.
 */
export class AddWrongOfficeHoldingSuperAgent1794700000000 implements MigrationInterface {
  name = 'AddWrongOfficeHoldingSuperAgent1794700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.parcel_movement_exception
        ADD COLUMN "actualHoldingSuperAgentId" integer NULL
          REFERENCES public.super_agent(id) ON DELETE RESTRICT
    `);
    await queryRunner.query(`
      ALTER TABLE public.parcel_movement_exception
        ADD CONSTRAINT "CHK_parcel_movement_exception_holding_office"
        CHECK (
          (kind = 'wrong_office' AND "actualHoldingSuperAgentId" IS NOT NULL
            AND "actualHoldingSuperAgentId" <> "superAgentId")
          OR
          (kind <> 'wrong_office' AND "actualHoldingSuperAgentId" IS NULL)
        ) NOT VALID
    `);
    await queryRunner.query(`
      ALTER TABLE public.parcel_movement_exception
        VALIDATE CONSTRAINT "CHK_parcel_movement_exception_holding_office"
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_parcel_movement_exception_holding_office"
        ON public.parcel_movement_exception ("actualHoldingSuperAgentId", status, "createdAt" DESC)
        WHERE kind = 'wrong_office'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`LOCK TABLE public.parcel_movement_exception IN ACCESS EXCLUSIVE MODE`);
    const rows: { exists: boolean }[] = await queryRunner.query(`
      SELECT EXISTS (
        SELECT 1 FROM public.parcel_movement_exception
         WHERE "actualHoldingSuperAgentId" IS NOT NULL
      ) AS "exists"
    `);
    if (rows[0]?.exists) {
      throw new Error('Cannot remove wrong-office holding-office evidence while reports exist');
    }
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_parcel_movement_exception_holding_office"`);
    await queryRunner.query(`ALTER TABLE public.parcel_movement_exception DROP CONSTRAINT IF EXISTS "CHK_parcel_movement_exception_holding_office"`);
    await queryRunner.query(`ALTER TABLE public.parcel_movement_exception DROP COLUMN IF EXISTS "actualHoldingSuperAgentId"`);
  }
}
