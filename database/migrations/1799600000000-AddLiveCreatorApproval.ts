import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Admin-approved creators for Live Discussions (owner decision 2026-12-14: a verified creator may go
 * live with 500 followers, or when a Kentexa admin approves them). One row per approved user.
 * Additive only. down() is empty: migrations are never rolled back on the live database.
 */
export class AddLiveCreatorApproval1799600000000 implements MigrationInterface {
  name = 'AddLiveCreatorApproval1799600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.live_creator_approval (
        "userId" integer PRIMARY KEY,
        "approvedByUserId" integer NULL,
        "approvedAt" timestamptz NOT NULL DEFAULT now()
      )`);
  }

  public async down(_q: QueryRunner): Promise<void> {
    // Intentionally empty: migrations are never rolled back on the live database (owner rule).
  }
}
