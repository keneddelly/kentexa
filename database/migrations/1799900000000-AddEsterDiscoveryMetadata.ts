import { MigrationInterface, QueryRunner } from 'typeorm';

/** Store structured listing cards alongside Ester's persistent chat messages. */
export class AddEsterDiscoveryMetadata1799900000000 implements MigrationInterface {
  name = 'AddEsterDiscoveryMetadata1799900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.ester_guide_message
      ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE public.ester_guide_message DROP COLUMN IF EXISTS metadata');
  }
}
