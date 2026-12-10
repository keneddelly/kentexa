import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Kentexa Growth Representative, phase 1 (issue #510, plan approved 2026-12-10).
 * Prospects, drafts, approvals, hand-sent records and the global do-not-contact list.
 * No contact-details column: storing business contact details waits for the legal review.
 * Additive: five new tables. Owner rule: never run down() on live.
 */
export class AddGrowthRepresentative1798800000000 implements MigrationInterface {
  name = 'AddGrowthRepresentative1798800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.growth_leads (
        id serial PRIMARY KEY,
        name varchar(160) NOT NULL,
        platform varchar(20) NOT NULL CHECK (platform IN ('instagram','facebook','tiktok','google','linkedin','whatsapp','website','other')),
        "sourceUrl" text NOT NULL,
        category varchar(60),
        location varchar(120),
        status varchar(24) NOT NULL DEFAULT 'discovered',
        score integer,
        "scoreBreakdown" jsonb,
        notes text,
        "createdByUserId" integer,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_growth_leads_platform_source" ON public.growth_leads (platform, lower("sourceUrl"))`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS public.growth_drafts (
        id serial PRIMARY KEY,
        "leadId" integer NOT NULL REFERENCES public.growth_leads(id) ON DELETE CASCADE,
        language varchar(2) NOT NULL CHECK (language IN ('sw','en')),
        "featureKey" varchar(60) NOT NULL,
        body text NOT NULL,
        recipient text NOT NULL,
        platform varchar(20) NOT NULL,
        action varchar(20) NOT NULL CHECK (action IN ('comment','direct_message','email','proposal')),
        "contentHash" varchar(64) NOT NULL,
        "kbVersion" integer NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'draft',
        "createdByUserId" integer,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_growth_drafts_lead" ON public.growth_drafts ("leadId")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS public.growth_approvals (
        id serial PRIMARY KEY,
        "draftId" integer NOT NULL REFERENCES public.growth_drafts(id) ON DELETE CASCADE,
        recipient text NOT NULL,
        platform varchar(20) NOT NULL,
        action varchar(20) NOT NULL,
        "contentHash" varchar(64) NOT NULL,
        "approvedByUserId" integer NOT NULL,
        "approvedAt" timestamptz NOT NULL DEFAULT now(),
        "expiresAt" timestamptz NOT NULL,
        revoked boolean NOT NULL DEFAULT false
      )
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS public.growth_actions (
        id serial PRIMARY KEY,
        "draftId" integer NOT NULL REFERENCES public.growth_drafts(id) ON DELETE CASCADE,
        "approvalId" integer NOT NULL REFERENCES public.growth_approvals(id),
        status varchar(24) NOT NULL DEFAULT 'sent_by_hand',
        note text,
        "recordedByUserId" integer NOT NULL,
        "recordedAt" timestamptz NOT NULL DEFAULT now()
      )
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS public.growth_do_not_contact (
        id serial PRIMARY KEY,
        platform varchar(20) NOT NULL,
        recipient text NOT NULL,
        reason text,
        "createdByUserId" integer,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_growth_dnc_platform_recipient" ON public.growth_do_not_contact (platform, lower(recipient))`);
  }

  public async down(): Promise<void> {
    // Intentionally empty: owner rule, no down() runs on live.
  }
}
