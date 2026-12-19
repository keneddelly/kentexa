import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Social email digest (owner approved 2026-12-13): an email address is used for social events
 * (replies, comments, follows, reviews, saves) as ONE daily digest. Adds:
 *  - user."emailVerifiedAt": when the address was proven (email code or Google). Only verified
 *    addresses get email.
 *  - user."emailDigestOff": the person unsubscribed from the digest.
 *  - notification_email_queue: social notifications waiting for the next digest.
 * Guarded: the "user" table is created by baseline/sync, not by migrations.
 */
export class AddSocialEmailDigest1799200000000 implements MigrationInterface {
  name = 'AddSocialEmailDigest1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass('public."user"') IS NOT NULL THEN
          ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "emailVerifiedAt" timestamptz NULL;
          ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "emailDigestOff" boolean NOT NULL DEFAULT false;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.notification_email_queue (
        id serial PRIMARY KEY,
        "userId" integer NOT NULL,
        title varchar(200) NOT NULL,
        body text NOT NULL DEFAULT '',
        "actionUrl" text NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "sentAt" timestamptz NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_notification_email_queue_user_unsent" ON public.notification_email_queue ("userId") WHERE "sentAt" IS NULL`,
    );
  }

  // Intentionally empty: migrations are never rolled back on the live database (owner rule).
  public async down(): Promise<void> {}
}
