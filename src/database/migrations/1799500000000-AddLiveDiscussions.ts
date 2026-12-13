import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Kentexa Live Discussions (owner approved 2026-12-13: general live events, football first).
 * A live discussion is a row linked to an EXISTING post (public.business_feed_item). Comments,
 * replies, reactions, polls, reports and shares stay on that post; nothing is copied.
 *   live_discussion_category  admin-managed category labels (football, entertainment, ...)
 *   live_discussion           title, category, lifecycle status, optional times, optional community,
 *                             optional event details (JSON), moderator lock flag
 * Additive only. Guarded with to_regclass because baseline creates these tables.
 * Owner rule: never run down() on live.
 */
export class AddLiveDiscussions1799500000000 implements MigrationInterface {
  name = 'AddLiveDiscussions1799500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS public.live_discussion_category (
        slug varchar(40) PRIMARY KEY,
        label_en varchar(80) NOT NULL,
        label_sw varchar(80) NOT NULL,
        label_fr varchar(80) NOT NULL,
        sort_order integer NOT NULL DEFAULT 0,
        is_active boolean NOT NULL DEFAULT true,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      INSERT INTO public.live_discussion_category (slug, label_en, label_sw, label_fr, sort_order)
      VALUES
        ('football', 'Football', 'Soka', 'Football', 1),
        ('entertainment', 'Entertainment', 'Burudani', 'Divertissement', 2),
        ('relationships', 'Relationships', 'Mahusiano', 'Relations', 3),
        ('campus', 'Campus', 'Chuo', 'Campus', 4),
        ('business', 'Business', 'Biashara', 'Entreprise', 5),
        ('general', 'General', 'Jumla', 'Général', 6)
      ON CONFLICT (slug) DO NOTHING`);

    const hasPost = await q.query(`SELECT to_regclass('public.business_feed_item') AS t`);
    const hasCommunity = await q.query(`SELECT to_regclass('public.community') AS t`);
    const postRef = hasPost[0]?.t ? `REFERENCES public.business_feed_item(id) ON DELETE CASCADE` : '';
    const communityRef = hasCommunity[0]?.t ? `REFERENCES public.community(id) ON DELETE SET NULL` : '';

    await q.query(`
      CREATE TABLE IF NOT EXISTS public.live_discussion (
        id serial PRIMARY KEY,
        "postId" integer NOT NULL UNIQUE ${postRef},
        "organiserUserId" integer NULL REFERENCES public."user"(id) ON DELETE SET NULL,
        "organiserBusinessId" integer NULL,
        title varchar(160) NOT NULL,
        description text NULL,
        "categorySlug" varchar(40) NOT NULL REFERENCES public.live_discussion_category(slug),
        status varchar(12) NOT NULL DEFAULT 'upcoming',
        "startsAt" timestamptz NULL,
        "endsAt" timestamptz NULL,
        "communityId" integer NULL ${communityRef},
        "eventDetails" jsonb NULL,
        "isLocked" boolean NOT NULL DEFAULT false,
        "lockedByUserId" integer NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_live_discussion_status" CHECK (status IN ('upcoming', 'active', 'ended', 'archived'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_live_discussion_status_start" ON public.live_discussion (status, "startsAt")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_live_discussion_category_status" ON public.live_discussion ("categorySlug", status)`);
  }

  public async down(_q: QueryRunner): Promise<void> {
    // Intentionally empty: migrations are never rolled back on the live database (owner rule).
  }
}
