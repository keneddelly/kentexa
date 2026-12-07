import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Personalised suggestions switch (recommendations design 4b, approved 2026-12-07). On by
 * default. Additive only. Owner rule: never run down() on live.
 */
export class AddPersonalSuggestions1798500000000 implements MigrationInterface {
  name = 'AddPersonalSuggestions1798500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "personalSuggestions" boolean NOT NULL DEFAULT true`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Owner rule: never run down() on live. Kept for local resets only.
    await q.query(`ALTER TABLE public."user" DROP COLUMN IF EXISTS "personalSuggestions"`);
  }
}
