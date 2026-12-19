import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Suggestions engine phase 1: a person's dismissed suggestions (30-day cool-down in code).
 * Additive only. Owner rule: never run down() on live.
 */
export class AddSuggestionDismissals1798900000000 implements MigrationInterface {
  name = 'AddSuggestionDismissals1798900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.suggestion_dismissals (
        id serial PRIMARY KEY,
        "userId" integer NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
        "ruleKey" varchar(60) NOT NULL,
        "scopeId" varchar(80) NOT NULL,
        "dismissedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_suggestion_dismissal" UNIQUE ("userId", "ruleKey", "scopeId"))`);
  }

  public async down(): Promise<void> {
    // Intentionally empty: owner rule, never roll back on live.
  }
}
