import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAudienceEmailAmbiguousDeliveryState1800003800000 implements MigrationInterface {
  name = 'AddAudienceEmailAmbiguousDeliveryState1800003800000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE public.audience_email_campaign_delivery
      DROP CONSTRAINT IF EXISTS "CHK_audience_campaign_delivery_status"`);
    await q.query(`ALTER TABLE public.audience_email_campaign_delivery
      ADD CONSTRAINT "CHK_audience_campaign_delivery_status"
      CHECK(status IN ('pending','sending','sent','failed','unknown'))`);
    await q.query(`ALTER TABLE public.audience_email_campaign_delivery
      ADD COLUMN IF NOT EXISTS "smtpAcceptedAt" timestamptz NULL,
      ADD COLUMN IF NOT EXISTS "smtpMessageId" varchar(500) NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    // Do not downgrade unknown deliveries: doing so could make them eligible for an unsafe resend.
    await q.query(`ALTER TABLE public.audience_email_campaign_delivery
      DROP COLUMN IF EXISTS "smtpAcceptedAt",
      DROP COLUMN IF EXISTS "smtpMessageId"`);
    await q.query(`ALTER TABLE public.audience_email_campaign_delivery
      DROP CONSTRAINT IF EXISTS "CHK_audience_campaign_delivery_status"`);
    await q.query(`ALTER TABLE public.audience_email_campaign_delivery
      ADD CONSTRAINT "CHK_audience_campaign_delivery_status"
      CHECK(status IN ('pending','sending','sent','failed')) NOT VALID`);
  }
}