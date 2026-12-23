import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Permanently retires the legacy Early Access registration subsystem.
 *
 * This intentionally deletes its registration and OTP data. No other Kentexa
 * tables are touched. DROP TABLE is not CASCADE so unexpected dependencies
 * fail the migration safely instead of deleting unrelated database objects.
 */
export class RetireEarlyAccess1800003900000 implements MigrationInterface {
  name = 'RetireEarlyAccess1800003900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS public.early_access_otp');
    await queryRunner.query('DROP TABLE IF EXISTS public.early_access_registration');
  }

  public async down(): Promise<void> {
    throw new Error(
      'RetireEarlyAccess is irreversible: deleted registration and OTP data cannot be restored.',
    );
  }
}
