import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds a terminal state for an assignment redirected after wrong-office custody acceptance. */
export class AddRedirectedParcelRunAssignmentStatus1794800000000 implements MigrationInterface {
  name = 'AddRedirectedParcelRunAssignmentStatus1794800000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE public.parcel_run_assignment_status ADD VALUE IF NOT EXISTS 'redirected'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const rows: { exists: boolean }[] = await queryRunner.query(
      `SELECT EXISTS (SELECT 1 FROM public.parcel_run_assignment WHERE status::text='redirected') AS "exists"`,
    );
    if (rows[0]?.exists) throw new Error('Cannot remove redirected assignment status while redirected assignments exist');
    // PostgreSQL does not support removing a single enum value safely in-place.
    throw new Error('The redirected enum value is intentionally retained on rollback');
  }
}
