import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateAudienceEmailCampaigns1800003700000 implements MigrationInterface {
  name = 'CreateAudienceEmailCampaigns1800003700000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS public.audience_email_campaign (
      id bigserial PRIMARY KEY, name varchar(160) NOT NULL, subject varchar(200) NOT NULL,
      body text NOT NULL, status varchar(16) NOT NULL DEFAULT 'draft',
      "recipientCount" integer NOT NULL DEFAULT 0, "sentCount" integer NOT NULL DEFAULT 0,
      "failedCount" integer NOT NULL DEFAULT 0, "createdBy" integer NULL REFERENCES public."user"(id) ON DELETE SET NULL,
      "queuedAt" timestamptz NULL, "completedAt" timestamptz NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_audience_campaign_status" CHECK(status IN ('draft','sending','completed','cancelled'))
    )`);
    await q.query(`CREATE TABLE IF NOT EXISTS public.audience_email_campaign_delivery (
      id bigserial PRIMARY KEY, "campaignId" bigint NOT NULL REFERENCES public.audience_email_campaign(id) ON DELETE CASCADE,
      "subscriberId" bigint NOT NULL REFERENCES public.audience_subscriber(id) ON DELETE CASCADE,
      status varchar(16) NOT NULL DEFAULT 'pending', attempts smallint NOT NULL DEFAULT 0,
      "lastError" varchar(500) NULL, "claimedAt" timestamptz NULL, "sentAt" timestamptz NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_audience_campaign_delivery_status" CHECK(status IN ('pending','sending','sent','failed')),
      CONSTRAINT "UQ_audience_campaign_subscriber" UNIQUE("campaignId","subscriberId")
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_audience_campaign_delivery_queue" ON public.audience_email_campaign_delivery(status,"claimedAt",id)`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS public.audience_email_campaign_delivery');
    await q.query('DROP TABLE IF EXISTS public.audience_email_campaign');
  }
}