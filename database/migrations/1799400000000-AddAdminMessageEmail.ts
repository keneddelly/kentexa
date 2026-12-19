import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Admin messages by email, and existing accounts can receive email (owner approved 2026-12-13):
 *  - announcements."sendEmail": the admin/staff message is also emailed to verified addresses.
 *  - user."emailVerifiedAt" backfill: an account that already has an email and was verified at
 *    sign-up (code or Google) counts as verified, so it can receive notifications. Accounts with
 *    no email are not changed.
 * Guarded: "announcements" and "user" are created by baseline/sync, not by migrations.
 */
export class AddAdminMessageEmail1799400000000 implements MigrationInterface {
  name = 'AddAdminMessageEmail1799400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass('public.announcements') IS NOT NULL THEN
          ALTER TABLE public.announcements ADD COLUMN IF NOT EXISTS "sendEmail" boolean NOT NULL DEFAULT false;
        END IF;
        IF to_regclass('public."user"') IS NOT NULL THEN
          -- "user" has createdAt but no updatedAt: use createdAt when it exists, else now().
          IF EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'user' AND column_name = 'createdAt') THEN
            UPDATE public."user"
               SET "emailVerifiedAt" = COALESCE("createdAt", now())
             WHERE email IS NOT NULL AND "isVerified" = true AND "emailVerifiedAt" IS NULL;
          ELSE
            UPDATE public."user"
               SET "emailVerifiedAt" = now()
             WHERE email IS NOT NULL AND "isVerified" = true AND "emailVerifiedAt" IS NULL;
          END IF;
        END IF;
      END $$;
    `);
  }

  // Intentionally empty: migrations are never rolled back on the live database (owner rule).
  public async down(): Promise<void> {}
}
