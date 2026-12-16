import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Canonicalizes direct Buyer-to-Buyer conversations independently of which
 * participant initiated the first message. Legacy seller_id/customer_id remain
 * untouched for compatibility with existing inbox endpoints and messages.
 */
export class AddBuyerBuyerCanonicalConversationKey1799700000000 implements MigrationInterface {
  name = 'AddBuyerBuyerCanonicalConversationKey1799700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.conversation
      ADD COLUMN IF NOT EXISTS "buyerBuyerPairKey" varchar(64) NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "idx_conversation_buyer_buyer_pair_key"
      ON public.conversation ("buyerBuyerPairKey")
      WHERE "buyerBuyerPairKey" IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS public."idx_conversation_buyer_buyer_pair_key"');
    await queryRunner.query('ALTER TABLE public.conversation DROP COLUMN IF EXISTS "buyerBuyerPairKey"');
  }
}
