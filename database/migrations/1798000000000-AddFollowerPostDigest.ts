import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Follower post digest (owner approved 2026-11-28 "ok go ahead"): a person who follows a
 * business can get ONE email a day listing new public posts from those businesses. Opt-in:
 * emailPostUpdates defaults to false, so nothing is sent until a person turns it on.
 * lastPostDigestAt is the cut-off for the next digest. Additive only.
 * Owner rule: never run down() on live.
 */
export class AddFollowerPostDigest1798000000000 implements MigrationInterface {
  name = 'AddFollowerPostDigest1798000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "emailPostUpdates" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "lastPostDigestAt" timestamptz NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Owner rule: never run down() on live. Kept for local resets only.
    await q.query(`ALTER TABLE public."user" DROP COLUMN IF EXISTS "lastPostDigestAt"`);
    await q.query(`ALTER TABLE public."user" DROP COLUMN IF EXISTS "emailPostUpdates"`);
  }
}
