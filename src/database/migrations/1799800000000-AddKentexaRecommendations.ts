import { MigrationInterface, QueryRunner } from 'typeorm';

/** Personalised discovery preferences and auditable recommendation impressions. */
export class AddKentexaRecommendations1799800000000 implements MigrationInterface {
  name = 'AddKentexaRecommendations1799800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.recommendation_preference (
        user_id integer PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
        personalized_enabled boolean NOT NULL DEFAULT true,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.recommendation_impression (
        id bigserial PRIMARY KEY,
        user_id integer REFERENCES public."user"(id) ON DELETE CASCADE,
        visitor_id varchar(64),
        surface varchar(20) NOT NULL CHECK (surface IN ('wafuate','gundua','jumuiya')),
        target_type varchar(20) NOT NULL CHECK (target_type IN ('profile','product','service','community')),
        target_id integer NOT NULL CHECK (target_id > 0),
        rank integer NOT NULL CHECK (rank > 0),
        shown_at timestamptz NOT NULL DEFAULT now(),
        clicked_at timestamptz,
        CHECK (user_id IS NOT NULL OR visitor_id IS NOT NULL)
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_recommendation_impression_user_surface_shown
      ON public.recommendation_impression (user_id, surface, shown_at DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_recommendation_impression_visitor_surface_shown
      ON public.recommendation_impression (visitor_id, surface, shown_at DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_recommendation_impression_target
      ON public.recommendation_impression (target_type, target_id, shown_at DESC)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS public.recommendation_impression');
    await queryRunner.query('DROP TABLE IF EXISTS public.recommendation_preference');
  }
}
