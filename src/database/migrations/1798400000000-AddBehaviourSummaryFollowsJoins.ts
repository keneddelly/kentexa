import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds follows and joins to the daily behaviour summary (recommendations spec §5, step 4).
 * Additive only. Owner rule: never run down() on live.
 */
export class AddBehaviourSummaryFollowsJoins1798400000000 implements MigrationInterface {
  name = 'AddBehaviourSummaryFollowsJoins1798400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE public.behaviour_daily_summary
      ADD COLUMN IF NOT EXISTS "followedProfiles" jsonb NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS "joinedCommunities" jsonb NOT NULL DEFAULT '[]'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Owner rule: never run down() on live. Kept for local resets only.
    await q.query(`ALTER TABLE public.behaviour_daily_summary DROP COLUMN IF EXISTS "followedProfiles", DROP COLUMN IF EXISTS "joinedCommunities"`);
  }
}
