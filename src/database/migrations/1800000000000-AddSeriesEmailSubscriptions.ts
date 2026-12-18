import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Email-only opt-ins for new episodes. Separate from account email verification and in-app follows.
 * Additive schema change; addresses are never exposed through public series APIs.
 */
export class AddSeriesEmailSubscriptions1800000000000 implements MigrationInterface {
  name = 'AddSeriesEmailSubscriptions1800000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.content_series_email_subscription (
        id serial PRIMARY KEY,
        "seriesId" integer NOT NULL REFERENCES public.content_series(id) ON DELETE CASCADE,
        email varchar(254) NOT NULL,
        "lastSeenEpisodePostId" integer NULL REFERENCES public.business_feed_item(id) ON DELETE SET NULL,
        status varchar(12) NOT NULL DEFAULT 'active',
        "consentedAt" timestamptz NOT NULL DEFAULT now(),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_content_series_email_subscription" UNIQUE ("seriesId", email),
        CONSTRAINT "CHK_content_series_email_subscription_status" CHECK (status IN ('active', 'unsubscribed'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_content_series_email_subscription_active"
      ON public.content_series_email_subscription ("seriesId", status) WHERE status = 'active'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS public.content_series_email_subscription`);
  }
}
