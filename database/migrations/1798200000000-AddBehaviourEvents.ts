import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Behaviour events (spec approved 2026-12-07): raw VIEW and SEARCH events, purged after 90
 * days by BehaviourService. Additive only. Owner rule: never run down() on live.
 */
export class AddBehaviourEvents1798200000000 implements MigrationInterface {
  name = 'AddBehaviourEvents1798200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS public.behaviour_event (
      id SERIAL PRIMARY KEY,
      kind varchar(10) NOT NULL,
      "targetType" varchar(20) NULL,
      "targetId" integer NULL,
      query varchar(200) NULL,
      "resultCount" integer NULL,
      "userId" integer NULL,
      "visitorId" varchar(64) NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_behaviour_event_created" ON public.behaviour_event ("createdAt")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Owner rule: never run down() on live. Kept for local resets only.
    await q.query(`DROP TABLE IF EXISTS public.behaviour_event`);
  }
}
