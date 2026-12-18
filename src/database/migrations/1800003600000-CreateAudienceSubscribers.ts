import { MigrationInterface, QueryRunner } from 'typeorm';
/** Legacy audience contacts are subscribers, not user accounts. Consent evidence is tracked separately. */
export class CreateAudienceSubscribers1800003600000 implements MigrationInterface {
  name = 'CreateAudienceSubscribers1800003600000';
  public async up(q:QueryRunner):Promise<void>{
    await q.query(`CREATE TABLE IF NOT EXISTS public.audience_subscriber(
      id bigserial PRIMARY KEY,email varchar(254) NOT NULL,source varchar(80) NOT NULL DEFAULT 'legacy_import',
      "sourceLabel" varchar(160) NULL,status varchar(16) NOT NULL DEFAULT 'active',
      "consentStatus" varchar(16) NOT NULL DEFAULT 'unverified',"consentSource" varchar(160) NULL,
      "consentEvidence" text NULL,"consentedAt" timestamptz NULL,"sourceAddedAt" timestamptz NULL,
      "sourceModifiedAt" timestamptz NULL,"userId" integer NULL REFERENCES public."user"(id) ON DELETE SET NULL,
      "importedAt" timestamptz NOT NULL DEFAULT now(),"createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_audience_subscriber_status" CHECK(status IN('active','unsubscribed')),
      CONSTRAINT "CHK_audience_subscriber_consent" CHECK("consentStatus" IN('unverified','verified','rejected')),
      CONSTRAINT "UQ_audience_subscriber_email" UNIQUE(email))`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_audience_subscriber_status" ON public.audience_subscriber(status,"consentStatus")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_audience_subscriber_user" ON public.audience_subscriber("userId") WHERE "userId" IS NOT NULL`);
  }
  public async down(q:QueryRunner):Promise<void>{await q.query('DROP TABLE IF EXISTS public.audience_subscriber');}
}