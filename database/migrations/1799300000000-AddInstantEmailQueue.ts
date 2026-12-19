import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Instant message emails (owner approved 2026-12-13): a queued row marked instant is sent within
 * about 5 minutes, batched per person, instead of waiting for the daily digest. Adds the flag to
 * notification_email_queue (created by AddSocialEmailDigest).
 */
export class AddInstantEmailQueue1799300000000 implements MigrationInterface {
  name = 'AddInstantEmailQueue1799300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.notification_email_queue ADD COLUMN IF NOT EXISTS instant boolean NOT NULL DEFAULT false`);
  }

  // Intentionally empty: migrations are never rolled back on the live database (owner rule).
  public async down(): Promise<void> {}
}
