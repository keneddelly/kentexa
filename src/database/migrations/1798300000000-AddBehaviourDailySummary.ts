import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Nightly per-person summaries of behaviour events (spec §5, approved 2026-12-07).
 * Additive only. Owner rule: never run down() on live.
 */
export class AddBehaviourDailySummary1798300000000 implements MigrationInterface {
  name = 'AddBehaviourDailySummary1798300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS public.behaviour_daily_summary (
      id SERIAL PRIMARY KEY,
      day date NOT NULL,
      "subjectKey" varchar(40) NOT NULL,
      "userId" integer NULL,
      "visitorId" varchar(64) NULL,
      "viewCount" integer NOT NULL DEFAULT 0,
      kinds jsonb NOT NULL DEFAULT '{}',
      "profileViews" jsonb NOT NULL DEFAULT '{}',
      "searchCounts" jsonb NOT NULL DEFAULT '{}',
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_behaviour_daily_summary_day_subject" ON public.behaviour_daily_summary (day, "subjectKey")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Owner rule: never run down() on live. Kept for local resets only.
    await q.query(`DROP TABLE IF EXISTS public.behaviour_daily_summary`);
  }
}
