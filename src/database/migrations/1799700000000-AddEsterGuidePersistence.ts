import { MigrationInterface, QueryRunner } from 'typeorm';

/** Persistent private message history and reminder preference for Ester. */
export class AddEsterGuidePersistence1799700000000 implements MigrationInterface {
  name = 'AddEsterGuidePersistence1799700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.ester_guide_thread (
        user_id integer PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
        reminders_enabled boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.ester_guide_message (
        id bigserial PRIMARY KEY,
        user_id integer NOT NULL REFERENCES public.ester_guide_thread(user_id) ON DELETE CASCADE,
        sender varchar(16) NOT NULL CHECK (sender IN ('user', 'ester')),
        content text NOT NULL,
        answered boolean,
        feature_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
        message_kind varchar(24) NOT NULL DEFAULT 'chat',
        title varchar(120),
        action_label varchar(60),
        action_page varchar(60),
        action_param varchar(120),
        action_url text,
        dedupe_key varchar(180) UNIQUE,
        source_type varchar(60),
        source_id integer,
        read_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ester_guide_message_user_id_id
      ON public.ester_guide_message (user_id, id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS public.ester_guide_message');
    await queryRunner.query('DROP TABLE IF EXISTS public.ester_guide_thread');
  }
}
