import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PUBLIC_TO_GUESTS } from '../commerce-profiles/public-visibility';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { CREATOR_MAX_SERIES, CREATOR_MIN_POSTS, SERIES_STATUSES, SERIES_TEXT, SeriesStatus, cleanTitle, neighbours, numberVisible, seriesPath, upcoming, validOrder } from './series-rules';
import { stripArticle } from './article-text';
import { SellerScopeService, SellerPermission } from '../business/seller-scope.service';
import { User } from '../users/entities/user.entity';
import { verifySeriesEmailToken } from './series-email-token';

/**
 * Mfululizo (Topic Series, issue #410, owner approved 2026-11-17): ordered episodes ("Sehemu")
 * that are existing posts. Comments, likes and views stay on the post; a series only orders them.
 *  - Everyone (guests too) reads PUBLISHED series, and sees only episodes whose post is public
 *    (PUBLIC_TO_GUESTS); a hidden or deleted post drops out and the numbers close up.
 *  - Signed-in people follow / unfollow a published series.
 *  - Admin creates, edits, publishes, archives, attaches public posts, removes and reorders
 *    (MVP: admin only; creators later behind a permission, owner choice).
 * Every change is an activity event. Before migration 1797400000000 runs, reads are empty.
 */
type Viewer = { id?: number | null; isAdmin?: boolean } | null | undefined;

const words = (r: { title?: string | null; body?: string | null; intent?: string | null }) => {
  const title = String(r.title || '').trim();
  if (title && title !== 'Moment') return title;
  return stripArticle(String(r.body || '')).split('\n').join(' ').trim();
};
/** A series cover is an image URL (uploaded, or episode 1's picture) or a plain colour: `color:#rrggbb`. */
const cleanCover = (v: any): string | null => {
  const t = String(v ?? '').trim().slice(0, 500);
  if (!t) return null;
  if (/^color:#[0-9a-f]{6}$/i.test(t)) return t.toLowerCase();
  if (/^(https?:\/\/|\/)/i.test(t)) return t;
  return null;
};
const cover = (r: any) => (Array.isArray(r.media) && r.media[0]?.url) || r.imageUrl || null;

@Injectable()
export class SeriesService {
  private tablesReady = false;
  private checkedAt = 0;

  constructor(
    private readonly db: DataSource,
    @Optional() private readonly activityEvents?: ActivityEventService,
    @Optional() private readonly notifications?: InAppNotificationService,
    @Optional() private readonly sellerScope?: SellerScopeService,
  ) {}

  async ready(): Promise<boolean> {
    if (!this.tablesReady && Date.now() - this.checkedAt > 60_000) {
      this.checkedAt = Date.now();
      try {
        const [row] = await this.db.query(`SELECT to_regclass('public.content_series_episode') IS NOT NULL AS ok`);
        this.tablesReady = Boolean(row?.ok);
      } catch { this.tablesReady = false; }
    }
    return this.tablesReady;
  }

  private event(eventType: string, actorId: number | null, targetId: number, metadata: Record<string, unknown> = {}) {
    try {
      this.activityEvents?.record({
        eventType, category: ActivityCategory.CONTENT, actorId, actorType: actorId ? 'user' : 'system',
        targetType: 'content_series', targetId, metadata, visibility: 'system', severity: 'info',
      } as any)?.catch?.(() => undefined);
    } catch { /* recording never blocks the action */ }
  }

  // ── Reading ────────────────────────────────────────────────────────────
  /** Published series, newest first; `topic` keeps those in a topic. Each with its visible count and latest episode. */
  async list(opts: { topic?: string; communityId?: number; limit?: number; profileId?: number } = {}, viewer?: Viewer) {
    if (!(await this.ready())) return [];
    const limit = Math.min(50, Math.max(1, Number(opts.limit) || 20));
    const params: any[] = [limit];
    let where = `s.status = 'published'`;
    if (opts.topic) { params.push(String(opts.topic)); where += ` AND EXISTS (SELECT 1 FROM public.content_series_topic st WHERE st."seriesId" = s.id AND st."topicKey" = $${params.length}::varchar)`; }
    if (opts.communityId) { params.push(Number(opts.communityId)); where += ` AND s."communityId" = $${params.length}::int`; }
    // Personal brand page (owner 2026-11-18): one profile's own series.
    // A profile shows its own series, plus the owner's series that are not linked to any profile yet.
    if (opts.profileId) {
      params.push(Number(opts.profileId));
      const p = params.length;
      where += ` AND (s."commerceProfileId" = $${p}::int OR (s."commerceProfileId" IS NULL AND s."ownerUserId" = (SELECT cp."ownerId" FROM public.commerce_profile cp WHERE cp.id = $${p}::int)))`;
    }
    const rows: any[] = await this.db.query(`
      SELECT s.id, s.title, s.description, s."coverUrl", s."publishedAt", s."communityId",
             COALESCE(cp."displayName", u.name) AS publisher, COALESCE(cp."photoUrl", u."avatarUrl") AS "publisherPhoto",
             (SELECT COUNT(*)::int FROM public.content_series_episode e JOIN public.business_feed_item x ON x.id = e."postId"
               WHERE e."seriesId" = s.id AND ${PUBLIC_TO_GUESTS('x')}) AS episodes,
             (SELECT MAX(e."createdAt") FROM public.content_series_episode e JOIN public.business_feed_item x ON x.id = e."postId"
               WHERE e."seriesId" = s.id AND ${PUBLIC_TO_GUESTS('x')}) AS "latestAt",
             (SELECT COUNT(*)::int FROM public.content_series_follow f WHERE f."seriesId" = s.id) AS followers,
             (SELECT COALESCE(SUM(x."viewCount"), 0)::int FROM public.content_series_episode e JOIN public.business_feed_item x ON x.id = e."postId" WHERE e."seriesId" = s.id AND ${PUBLIC_TO_GUESTS('x')}) AS views,
             (SELECT p."displayPrice" FROM public.product p WHERE p.id = s."productId") AS price,
             COALESCE((SELECT array_agg(st."topicKey" ORDER BY st."topicKey") FROM public.content_series_topic st WHERE st."seriesId" = s.id), '{}') AS topics
        FROM public.content_series s
        LEFT JOIN public.commerce_profile cp ON cp.id = s."commerceProfileId"
        LEFT JOIN public."user" u ON u.id = s."ownerUserId"
       WHERE ${where}
       ORDER BY COALESCE((SELECT MAX(e."createdAt") FROM public.content_series_episode e WHERE e."seriesId" = s.id), s."publishedAt") DESC NULLS LAST, s.id DESC
       LIMIT $1::int`, params);
    const followed = await this.followedSet(viewer?.id, rows.map((r) => Number(r.id)));
    return rows.filter((r) => Number(r.episodes) > 0).map((r) => this.card(r, followed));
  }

  private card(r: any, followed: Set<number>) {
    const id = Number(r.id);
    return {
      id, title: r.title, description: r.description, coverUrl: r.coverUrl, path: seriesPath(id, r.title),
      price: r.price == null ? null : Number(r.price),
      publisher: r.publisher || 'KenteXa', publisherPhoto: r.publisherPhoto || null, communityId: r.communityId == null ? null : Number(r.communityId),
      topics: Array.isArray(r.topics) ? r.topics : [], episodes: Number(r.episodes || 0), followers: Number(r.followers || 0), views: Number(r.views || 0),
      latestAt: r.latestAt || null, publishedAt: r.publishedAt || null, following: followed.has(id),
    };
  }

  private async followedSet(userId: number | null | undefined, ids: number[]): Promise<Set<number>> {
    if (!userId || !ids.length) return new Set();
    const rows: any[] = await this.db.query(`SELECT "seriesId" FROM public.content_series_follow WHERE "userId" = $1::int AND "seriesId" = ANY($2::int[])`, [userId, ids]).catch(() => []);
    return new Set(rows.map((r) => Number(r.seriesId)));
  }

  /** One series with its visible episodes in order. A draft or archived series is for admin only. */
  async get(id: number, viewer?: Viewer) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    const [s] = await this.db.query(`
      SELECT s.*, COALESCE(cp."displayName", u.name) AS publisher, COALESCE(cp."photoUrl", u."avatarUrl") AS "publisherPhoto",
             c.name AS "communityName",
             (SELECT COUNT(*)::int FROM public.content_series_follow f WHERE f."seriesId" = s.id) AS followers,
             (SELECT COALESCE(SUM(x."viewCount"), 0)::int FROM public.content_series_episode e JOIN public.business_feed_item x ON x.id = e."postId" WHERE e."seriesId" = s.id AND ${PUBLIC_TO_GUESTS('x')}) AS views,
             COALESCE((SELECT array_agg(st."topicKey" ORDER BY st."topicKey") FROM public.content_series_topic st WHERE st."seriesId" = s.id), '{}') AS topics
        FROM public.content_series s
        LEFT JOIN public.commerce_profile cp ON cp.id = s."commerceProfileId"
        LEFT JOIN public."user" u ON u.id = s."ownerUserId"
        LEFT JOIN public.community c ON c.id = s."communityId"
       WHERE s.id = $1::int`, [id]);
    // Phase 5: the series' own creator manages it like admin does (drafts and hidden episodes too).
    const manage = Boolean(viewer?.isAdmin || (viewer?.id && s && Number(s.ownerUserId) === Number(viewer.id)));
    if (!s || (s.status !== 'published' && !manage)) throw new NotFoundException(SERIES_TEXT.missing);
    // Series linked to a digital product (owner-approved design): locked episodes are gated here.
    // A creator, an admin and a buyer of the linked product see every episode in full.
    const linked = s.productId != null ? Number(s.productId) : null;
    const gated = linked != null && !manage && !(await this.viewerBuys(viewer?.id, linked));
    const episodes = await this.episodes(id, gated);
    const followed = await this.followedSet(viewer?.id, [id]);
    const access = linked == null ? null : {
      productId: linked,
      productTitle: await this.productTitle(linked),
      freeCount: episodes.filter((e) => e.isFree).length,
      ...(manage ? {} : { youHaveAccess: !gated }),
    };
    return {
      ...this.card({ ...s, episodes: episodes.filter((e) => e.visible).length }, followed),
      status: s.status as SeriesStatus, communityName: s.communityName || null, canManage: manage,
      access,
      episodeList: manage ? episodes : episodes.filter((e) => e.visible),
    };
  }

  /** Whether this person bought the linked digital product (a paid or completed order). Fails closed. */
  private async viewerBuys(userId: number | null | undefined, productId: number): Promise<boolean> {
    if (!userId || !productId) return false;
    const [r] = await this.db.query(`SELECT 1 AS ok FROM public."order" WHERE "buyerId" = $1::int AND "productId" = $2::int
      AND status::text IN ('paid', 'completed') LIMIT 1`, [userId, productId]).catch(() => [null]);
    return Boolean(r);
  }

  private async productTitle(productId: number): Promise<string | null> {
    const [p] = await this.db.query(`SELECT name FROM public.product WHERE id = $1::int`, [productId]).catch(() => [null]);
    return p?.name ?? null;
  }

  /**
   * The episodes of a series in order: post details, whether it may be shown, and its number among the shown.
   * `gated`: the viewer has no access to the linked product, so a locked episode (not free) gives its title
   * and place only: no summary, cover, intent or post date, and no title taken from the body.
   */
  private async episodes(seriesId: number, gated = false) {
    const rows: any[] = await this.db.query(`
      SELECT e."postId", e.position, e.title AS "episodeTitle", e."createdAt", e."isFree",
             x.title, x.body, x.intent, x."imageUrl", x.media, x."createdAt" AS "postedAt",
             (${PUBLIC_TO_GUESTS('x')}) AS visible,
             (SELECT COUNT(*)::int FROM public.post_comment pc WHERE pc."postId" = x.id AND pc."isDeleted" = false) AS replies
        FROM public.content_series_episode e
        JOIN public.business_feed_item x ON x.id = e."postId"
       WHERE e."seriesId" = $1::int
       ORDER BY e.position ASC`, [seriesId]);
    const shown = numberVisible(rows.map((r) => ({ ...r, position: Number(r.position), visible: Boolean(r.visible) })));
    const numberOf = new Map(shown.map((r) => [Number(r.postId), r.number]));
    return rows.map((r) => {
      const locked = gated && !r.isFree;
      const base = {
        postId: Number(r.postId), position: Number(r.position), number: numberOf.get(Number(r.postId)) ?? null,
        isFree: Boolean(r.isFree), locked, addedAt: r.createdAt, visible: Boolean(r.visible),
      };
      if (locked) {
        return { ...base, title: (r.episodeTitle || '').trim() || `Sehemu ${Number(r.position)}`, summary: '', intent: null, cover: null, postedAt: null, replies: 0 };
      }
      return {
        ...base,
        title: (r.episodeTitle || '').trim() || words(r).slice(0, 120), summary: stripArticle(String(r.body || '')).split('\n').join(' ').slice(0, 180),
        intent: r.intent || null, cover: cover(r), postedAt: r.postedAt, replies: Number(r.replies || 0),
      };
    });
  }

  /** The series a post belongs to, for the bar on the post: its number, the total, previous and next. */
  async forPost(postId: number) {
    if (!(await this.ready())) return [];
    const series: any[] = await this.db.query(`
      SELECT s.id, s.title, s."productId" FROM public.content_series s
        JOIN public.content_series_episode e ON e."seriesId" = s.id
       WHERE e."postId" = $1::int AND s.status = 'published'
       ORDER BY s.id`, [postId]);
    const out: any[] = [];
    for (const s of series) {
      // The bar has no viewer, so a linked series' locked episodes show only their place and title.
      const list = (await this.episodes(Number(s.id), s.productId != null)).filter((e) => e.visible);
      const at = neighbours(list, postId);
      if (!at) continue;
      const brief = (e: any) => (e ? { postId: e.postId, number: e.number, title: e.title } : null);
      out.push({ id: Number(s.id), title: s.title, path: seriesPath(Number(s.id), s.title), number: list[at.index].number, total: list.length, prev: brief(at.prev), next: brief(at.next) });
    }
    return out;
  }

  /**
   * "Endelea na mfululizo": the next episodes after a post, from the first published series it belongs to.
   * Same visibility as the series itself; a locked episode (linked product not bought) keeps only its title and place.
   */
  async nextForPost(postId: number, viewerId: number | null, count = 2) {
    if (!(await this.ready())) return null;
    const [s] = await this.db.query(`
      SELECT s.id, s.title, s."productId" FROM public.content_series s
        JOIN public.content_series_episode e ON e."seriesId" = s.id
       WHERE e."postId" = $1::int AND s.status = 'published'
       ORDER BY s.id LIMIT 1`, [postId]);
    if (!s) return null;
    const linked = s.productId != null ? Number(s.productId) : null;
    const gated = linked != null && !(await this.viewerBuys(viewerId, linked));
    const list = (await this.episodes(Number(s.id), gated)).filter((e) => e.visible);
    const at = neighbours(list, postId);
    const next = upcoming(list, postId, count);
    if (!at || !next.length) return null;
    return {
      id: Number(s.id), title: s.title, path: seriesPath(Number(s.id), s.title),
      number: list[at.index].number, total: list.length,
      next: next.map((e) => ({
        postId: e.postId, number: e.number, title: e.title, locked: e.locked, isFree: e.isFree,
        cover: e.cover, intent: e.intent,
      })),
    };
  }

  // ── Following ──────────────────────────────────────────────────────────
  async follow(userId: number, seriesId: number, on: boolean) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    const [s] = await this.db.query(`SELECT id, status FROM public.content_series WHERE id = $1::int`, [seriesId]);
    if (!s) throw new NotFoundException(SERIES_TEXT.missing);
    if (on) {
      if (s.status !== 'published') throw new BadRequestException(SERIES_TEXT.notPublished);
      const ins = await this.db.query(`INSERT INTO public.content_series_follow ("seriesId", "userId") VALUES ($1::int, $2::int)
        ON CONFLICT DO NOTHING RETURNING "seriesId"`, [seriesId, userId]);
      if (ins?.length) this.event('SERIES_FOLLOWED', userId, seriesId);
    } else {
      await this.db.query(`DELETE FROM public.content_series_follow WHERE "seriesId" = $1::int AND "userId" = $2::int`, [seriesId, userId]);
    }
    const [n] = await this.db.query(`SELECT COUNT(*)::int AS n FROM public.content_series_follow WHERE "seriesId" = $1::int`, [seriesId]);
    return { following: on, followers: Number(n?.n || 0) };
  }

  // ── Creators (phase 5, owner 2026-11-17: "should be on") ────────────────
  /**
   * Who may make series: an account whose identity KenteXa verified, or one with at least
   * CREATOR_MIN_POSTS public posts of its own. Admin keeps the last word (archive any series).
   */
  async creatorStatus(userId: number) {
    if (!(await this.ready())) return { eligible: false, verified: false, posts: 0, need: CREATOR_MIN_POSTS, series: 0 };
    const [v] = await this.db.query(`SELECT 1 AS ok FROM public.identity_profile WHERE "userId" = $1::int AND status::text = 'verified' LIMIT 1`, [userId]).catch(() => [null]);
    const [p] = await this.db.query(`SELECT COUNT(*)::int AS n FROM public.business_feed_item x WHERE x."businessId" = $1::int AND ${PUBLIC_TO_GUESTS('x')}`, [userId]).catch(() => [{ n: 0 }]);
    const [c] = await this.db.query(`SELECT COUNT(*)::int AS n FROM public.content_series WHERE "ownerUserId" = $1::int`, [userId]).catch(() => [{ n: 0 }]);
    const posts = Number(p?.n || 0);
    return { eligible: Boolean(v) || posts >= CREATOR_MIN_POSTS, verified: Boolean(v), posts, need: CREATOR_MIN_POSTS, series: Number(c?.n || 0) };
  }

  private async assertCreator(userId: number) {
    const st = await this.creatorStatus(userId);
    if (!st.eligible) throw new ForbiddenException(SERIES_TEXT.notEligible);
    if (st.series >= CREATOR_MAX_SERIES) throw new BadRequestException(SERIES_TEXT.tooMany);
  }

  /** The creator's own series, every status. */
  async mine(userId: number) {
    if (!(await this.ready())) return [];
    const rows: any[] = await this.db.query(`
      SELECT s.id, s.title, s.status, s."coverUrl", s."updatedAt",
             (SELECT COUNT(*)::int FROM public.content_series_episode e WHERE e."seriesId" = s.id) AS episodes,
             (SELECT COUNT(*)::int FROM public.content_series_follow f WHERE f."seriesId" = s.id) AS followers,
             COALESCE((SELECT array_agg(st."topicKey" ORDER BY st."topicKey") FROM public.content_series_topic st WHERE st."seriesId" = s.id), '{}') AS topics
        FROM public.content_series s WHERE s."ownerUserId" = $1::int ORDER BY s."updatedAt" DESC LIMIT 50`, [userId]);
    return rows.map((r) => ({ ...r, id: Number(r.id), episodes: Number(r.episodes), followers: Number(r.followers), path: seriesPath(Number(r.id), r.title) }));
  }

  // ── Admin ──────────────────────────────────────────────────────────────
  async adminList() {
    if (!(await this.ready())) return [];
    const rows: any[] = await this.db.query(`
      SELECT s.id, s.title, s.status, s."coverUrl", s."updatedAt", s."publishedAt",
             (SELECT COUNT(*)::int FROM public.content_series_episode e WHERE e."seriesId" = s.id) AS episodes,
             (SELECT COUNT(*)::int FROM public.content_series_follow f WHERE f."seriesId" = s.id) AS followers,
             COALESCE((SELECT array_agg(st."topicKey" ORDER BY st."topicKey") FROM public.content_series_topic st WHERE st."seriesId" = s.id), '{}') AS topics
        FROM public.content_series s ORDER BY s."updatedAt" DESC LIMIT 200`);
    return rows.map((r) => ({ ...r, id: Number(r.id), episodes: Number(r.episodes), followers: Number(r.followers), path: seriesPath(Number(r.id), r.title) }));
  }

  private async cleanTopics(v: unknown): Promise<string[] | null> {
    if (v === undefined) return null;
    const keys = Array.isArray(v) ? [...new Set(v.map((k) => String(k).trim()).filter(Boolean))].slice(0, 5) : [];
    if (!keys.length) return [];
    const rows: any[] = await this.db.query(`SELECT key FROM public.feed_topic WHERE key = ANY($1::varchar[])`, [keys]);
    if (rows.length !== keys.length) throw new BadRequestException(SERIES_TEXT.topic);
    return keys;
  }

  private async cleanCommunity(v: unknown): Promise<number | null | undefined> {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const id = Number(v);
    const [c] = Number.isInteger(id) ? await this.db.query(`SELECT id FROM public.community WHERE id = $1::int`, [id]) : [];
    if (!c) throw new BadRequestException(SERIES_TEXT.community);
    return id;
  }

  async create(adminUserId: number, body: any, creator = false) {
    if (!(await this.ready())) throw new BadRequestException(SERIES_TEXT.missing);
    if (creator) await this.assertCreator(adminUserId);
    const title = cleanTitle(body?.title);
    if (!title) throw new BadRequestException(SERIES_TEXT.title);
    const topics = (await this.cleanTopics(body?.topics)) ?? [];
    // A creator's series belongs to no community (admin links communities) and to a profile they own.
    const communityId = creator ? null : (await this.cleanCommunity(body?.communityId)) ?? null;
    if (creator && body?.commerceProfileId != null) {
      const [own] = await this.db.query(`SELECT id FROM public.commerce_profile WHERE id = $1::int AND "ownerId" = $2::int`, [Number(body.commerceProfileId) || 0, adminUserId]);
      if (!own) body = { ...body, commerceProfileId: null };
    }
    const id = await this.db.transaction(async (m) => {
      const [row] = await m.query(`INSERT INTO public.content_series (title, description, "coverUrl", "ownerUserId", "commerceProfileId", "communityId", status, "createdByUserId")
        VALUES ($1::varchar, $2::text, $3::varchar, $4::int, $5::int, $6::int, 'draft', $4::int) RETURNING id`,
        [title, String(body?.description ?? '').trim().slice(0, 2000) || null, cleanCover(body?.coverUrl),
          adminUserId, Number.isInteger(Number(body?.commerceProfileId)) && Number(body?.commerceProfileId) > 0 ? Number(body.commerceProfileId) : null, communityId]);
      for (const k of topics) await m.query(`INSERT INTO public.content_series_topic ("seriesId", "topicKey") VALUES ($1::int, $2::varchar)`, [row.id, k]);
      return Number(row.id);
    });
    this.event('SERIES_CREATED', adminUserId, id, { title, creator });
    return this.get(id, { id: adminUserId, isAdmin: !creator });
  }

  async update(adminUserId: number, id: number, body: any, creator = false) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    const [s] = await this.db.query(`SELECT id, status, "publishedAt", "ownerUserId" FROM public.content_series WHERE id = $1::int`, [id]);
    if (!s || (creator && Number(s.ownerUserId) !== Number(adminUserId))) throw new NotFoundException(SERIES_TEXT.missing);
    if (creator && body?.communityId !== undefined) body = { ...body, communityId: undefined };
    const sets: string[] = []; const params: any[] = [id];
    const put = (col: string, val: any, cast: string) => { params.push(val); sets.push(`"${col}" = $${params.length}::${cast}`); };
    if (body?.title !== undefined) { const t = cleanTitle(body.title); if (!t) throw new BadRequestException(SERIES_TEXT.title); put('title', t, 'varchar'); }
    if (body?.description !== undefined) put('description', String(body.description ?? '').trim().slice(0, 2000) || null, 'text');
    if (body?.coverUrl !== undefined) put('coverUrl', cleanCover(body.coverUrl), 'varchar');
    const community = await this.cleanCommunity(body?.communityId);
    if (community !== undefined) put('communityId', community, 'int');
    if (body?.status !== undefined) {
      if (!SERIES_STATUSES.includes(body.status)) throw new BadRequestException(SERIES_TEXT.status);
      put('status', body.status, 'varchar');
      if (body.status === 'published' && !s.publishedAt) sets.push(`"publishedAt" = now()`);
    }
    const topics = await this.cleanTopics(body?.topics);
    await this.db.transaction(async (m) => {
      if (sets.length) await m.query(`UPDATE public.content_series SET ${sets.join(', ')}, "updatedAt" = now() WHERE id = $1::int`, params);
      if (topics) {
        await m.query(`DELETE FROM public.content_series_topic WHERE "seriesId" = $1::int`, [id]);
        for (const k of topics) await m.query(`INSERT INTO public.content_series_topic ("seriesId", "topicKey") VALUES ($1::int, $2::varchar)`, [id, k]);
      }
    });
    if (body?.status && body.status !== s.status) this.event(`SERIES_${String(body.status).toUpperCase()}`, adminUserId, id, { creator });
    return this.get(id, { id: adminUserId, isAdmin: !creator });
  }

  /** "kentexa.com/post/42-..." or "42" -> 42. */
  static postIdFrom(v: unknown): number | null {
    const s = String(v ?? '').trim();
    const m = s.match(/^(?:.*\/post\/)?(\d{1,10})(?:-[a-z0-9-]*)?\/?(?:[?#].*)?$/i);
    return m ? Number(m[1]) : null;
  }

  /** Attach a public post as the next episode. */
  /** A creator's own public posts that can be added as episodes (no links to copy). */
  async myPosts(userId: number) {
    if (!(await this.ready())) return [];
    return this.db.query(`SELECT x.id, x.title, LEFT(COALESCE(x.body, ''), 160) AS snippet, x."createdAt"
      FROM public.business_feed_item x WHERE x."businessId" = $1::int AND ${PUBLIC_TO_GUESTS('x')}
      ORDER BY x."createdAt" DESC LIMIT 50`, [userId]);
  }

  async addEpisode(adminUserId: number, seriesId: number, body: any, creator = false) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    const postId = SeriesService.postIdFrom(body?.post ?? body?.postId);
    if (!postId) throw new BadRequestException(SERIES_TEXT.post);
    const [post] = await this.db.query(`SELECT x.id, x."businessId" FROM public.business_feed_item x WHERE x.id = $1::int AND ${PUBLIC_TO_GUESTS('x')}`, [postId]);
    if (!post) throw new BadRequestException(SERIES_TEXT.post);
    // A creator adds only their own posts.
    if (creator && Number(post.businessId) !== Number(adminUserId)) throw new BadRequestException(SERIES_TEXT.notYours);
    const title = typeof body?.title === 'string' && body.title.trim() ? body.title.replace(/\s+/g, ' ').trim().slice(0, 120) : null;
    await this.db.transaction(async (m) => {
      const [s] = await m.query(`SELECT id, "ownerUserId", status FROM public.content_series WHERE id = $1::int FOR UPDATE`, [seriesId]);
      if (!s || (creator && Number(s.ownerUserId) !== Number(adminUserId))) throw new NotFoundException(SERIES_TEXT.missing);
      const [dupe] = await m.query(`SELECT 1 AS ok FROM public.content_series_episode WHERE "seriesId" = $1::int AND "postId" = $2::int`, [seriesId, postId]);
      if (dupe) throw new ConflictException(SERIES_TEXT.already);
      await m.query(`INSERT INTO public.content_series_episode ("seriesId", "postId", position, title, "addedByUserId")
        VALUES ($1::int, $2::int, COALESCE((SELECT MAX(position) FROM public.content_series_episode WHERE "seriesId" = $1::int), 0) + 1, $3::varchar, $4::int)`,
        [seriesId, postId, title, adminUserId]);
      if (s.status === 'published') {
        await m.query(`INSERT INTO public.content_series_email_delivery ("subscriptionId", "postId", status, "createdAt")
          SELECT sub.id, $2::int, 'pending', now()
            FROM public.content_series_email_subscription sub
           WHERE sub."seriesId" = $1::int AND sub.status = 'active'
          ON CONFLICT ("subscriptionId", "postId") DO NOTHING`, [seriesId, postId]);
      }
      await m.query(`UPDATE public.content_series SET "updatedAt" = now() WHERE id = $1::int`, [seriesId]);
    });
    this.event('SERIES_EPISODE_ADDED', adminUserId, seriesId, { postId });
    await this.tellFollowers(seriesId, postId, title).catch(() => undefined);
    return this.get(seriesId, { id: adminUserId, isAdmin: !creator });
  }

  async removeEpisode(adminUserId: number, seriesId: number, postId: number, creator = false) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    await this.db.transaction(async (m) => {
      const [s] = await m.query(`SELECT id, "ownerUserId" FROM public.content_series WHERE id = $1::int FOR UPDATE`, [seriesId]);
      if (!s || (creator && Number(s.ownerUserId) !== Number(adminUserId))) throw new NotFoundException(SERIES_TEXT.missing);
      await m.query(`DELETE FROM public.content_series_episode WHERE "seriesId" = $1::int AND "postId" = $2::int`, [seriesId, postId]);
      // Close the gap so the places stay 1..n.
      await m.query(`SET CONSTRAINTS "UQ_content_series_episode_position" DEFERRED`);
      await m.query(`UPDATE public.content_series_episode e SET position = r.n
        FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY position) AS n FROM public.content_series_episode WHERE "seriesId" = $1::int) r
        WHERE e.id = r.id AND e.position <> r.n`, [seriesId]);
      await m.query(`UPDATE public.content_series SET "updatedAt" = now() WHERE id = $1::int`, [seriesId]);
    });
    this.event('SERIES_EPISODE_REMOVED', adminUserId, seriesId, { postId, creator });
    return this.get(seriesId, { id: adminUserId, isAdmin: !creator });
  }

  /** New order: the full list of post ids, each once. One transaction, the series row locked. */
  async reorder(adminUserId: number, seriesId: number, postIds: unknown, creator = false) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    await this.db.transaction(async (m) => {
      const [s] = await m.query(`SELECT id, "ownerUserId" FROM public.content_series WHERE id = $1::int FOR UPDATE`, [seriesId]);
      if (!s || (creator && Number(s.ownerUserId) !== Number(adminUserId))) throw new NotFoundException(SERIES_TEXT.missing);
      const rows: any[] = await m.query(`SELECT "postId" FROM public.content_series_episode WHERE "seriesId" = $1::int`, [seriesId]);
      const order = validOrder(rows.map((r) => Number(r.postId)), postIds);
      if (!order) throw new ConflictException(SERIES_TEXT.order);
      await m.query(`SET CONSTRAINTS "UQ_content_series_episode_position" DEFERRED`);
      await m.query(`UPDATE public.content_series_episode e SET position = o.n
        FROM unnest($2::int[]) WITH ORDINALITY AS o("postId", n)
        WHERE e."seriesId" = $1::int AND e."postId" = o."postId"`, [seriesId, order]);
      await m.query(`UPDATE public.content_series SET "updatedAt" = now() WHERE id = $1::int`, [seriesId]);
    });
    this.event('SERIES_REORDERED', adminUserId, seriesId, { creator });
    return this.get(seriesId, { id: adminUserId, isAdmin: !creator });
  }

  // ── Digital product link (owner-approved design: series linked to a digital product) ──
  /**
   * The creator links one of their seller business's digital products to the series (productId), or unlinks it
   * (productId null), and says how many episodes stay free: the first `freeCount` by place. Other episodes are
   * locked to buyers of the product. Seller authority comes from the active role context and the canManageProducts
   * permission (SellerScopeService), never from the bare user id, and the product must belong to that business.
   */
  async setAccess(user: User, seriesId: number, body: any) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    const sellerId = await this.resolveSeller(user, 'canManageProducts');
    const unlink = body?.productId === null || body?.productId === '';
    let productId: number | null = null;
    if (!unlink) {
      productId = Number(body?.productId);
      if (!Number.isInteger(productId) || productId <= 0) throw new BadRequestException(SERIES_TEXT.product);
      const [p] = await this.db.query(`SELECT id, "productType", "sellerId" FROM public.product WHERE id = $1::int`, [productId]);
      if (!p || Number(p.sellerId) !== sellerId) throw new BadRequestException(SERIES_TEXT.productNotYours);
      if (p.productType !== 'digital') throw new BadRequestException(SERIES_TEXT.productNotDigital);
    }
    const freeCount = body?.freeCount === undefined ? null : Math.floor(Number(body.freeCount));
    if (freeCount !== null && (!Number.isFinite(freeCount) || freeCount < 0)) throw new BadRequestException(SERIES_TEXT.freeCount);
    await this.db.transaction(async (m) => {
      const [s] = await m.query(`SELECT id, "ownerUserId" FROM public.content_series WHERE id = $1::int FOR UPDATE`, [seriesId]);
      if (!s || Number(s.ownerUserId) !== Number(user.id)) throw new NotFoundException(SERIES_TEXT.missing);
      await m.query(`UPDATE public.content_series SET "productId" = $2::int, "updatedAt" = now() WHERE id = $1::int`, [seriesId, productId]);
      if (productId != null && freeCount !== null) {
        await m.query(`UPDATE public.content_series_episode e SET "isFree" = (e.position <= $2::int) WHERE e."seriesId" = $1::int`, [seriesId, freeCount]);
      }
    });
    this.event('SERIES_PRODUCT_LINKED', user.id, seriesId, { productId, freeCount, sellerId });
    return this.get(seriesId, { id: user.id, isAdmin: false });
  }

  /** The seller business's sales for the linked product: paid or completed orders only. Needs canViewRevenue. */
  async sales(user: User, seriesId: number) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    const sellerId = await this.resolveSeller(user, 'canViewRevenue');
    const [s] = await this.db.query(`SELECT id, "ownerUserId", "productId" FROM public.content_series WHERE id = $1::int`, [seriesId]);
    if (!s || Number(s.ownerUserId) !== Number(user.id)) throw new NotFoundException(SERIES_TEXT.missing);
    if (s.productId == null) return { linked: false, productId: null, orders: 0, buyers: 0, gross: 0, earned: 0 };
    const [own] = await this.db.query(`SELECT 1 AS ok FROM public.product WHERE id = $1::int AND "sellerId" = $2::int`, [Number(s.productId), sellerId]);
    if (!own) throw new NotFoundException(SERIES_TEXT.missing);
    const [r] = await this.db.query(`SELECT COUNT(*)::int AS orders, COUNT(DISTINCT "buyerId")::int AS buyers,
        COALESCE(SUM("totalAmount"), 0)::float AS gross, COALESCE(SUM("sellerAmount"), 0)::float AS earned
      FROM public."order" WHERE "productId" = $1::int AND status::text IN ('paid', 'completed')`, [Number(s.productId)]);
    return { linked: true, productId: Number(s.productId), orders: Number(r.orders), buyers: Number(r.buyers), gross: Number(r.gross), earned: Number(r.earned) };
  }

  /** Fails closed: without the seller scope service, or without the seller role and permission, nothing happens. */
  private async resolveSeller(user: User, permission: SellerPermission): Promise<number> {
    if (!this.sellerScope) throw new ForbiddenException(SERIES_TEXT.notSeller);
    try {
      return await this.sellerScope.resolve(user, permission);
    } catch {
      throw new ForbiddenException(SERIES_TEXT.notSeller);
    }
  }

  /**
   * Phase 4 (owner choice: in-app only): followers of a PUBLISHED series hear about a new episode,
   * at most once a day per series (a second episode the same day says nothing), never by SMS.
   */
  private async tellFollowers(seriesId: number, postId: number, episodeTitle: string | null) {
    if (!this.notifications) return 0;
    const [s] = await this.db.query(`SELECT id, title, status FROM public.content_series WHERE id = $1::int`, [seriesId]);
    if (!s || s.status !== 'published') return 0;
    const [recent] = await this.db.query(`SELECT 1 AS ok FROM public.notification
      WHERE "sourceType" = 'content_series' AND "sourceId" = $1::int AND "createdAt" > now() - interval '1 day' LIMIT 1`, [seriesId]).catch(() => [null]);
    if (recent) return 0;
    const [post] = await this.db.query(`SELECT title, body FROM public.business_feed_item WHERE id = $1::int`, [postId]);
    const what = (episodeTitle || words(post || {}) || '').slice(0, 120);
    const fans: any[] = await this.db.query(`SELECT "userId" FROM public.content_series_follow WHERE "seriesId" = $1::int LIMIT 5000`, [seriesId]);
    let sent = 0;
    for (const f of fans) {
      await this.notifications.notify({
        userId: Number(f.userId), type: 'system' as any, title: `Sehemu mpya: ${s.title}`,
        body: what || 'Sehemu mpya imeongezwa kwenye mfululizo unaoufuata.',
        actionPage: 'PostDetail', actionParam: String(postId), sourceType: 'content_series', sourceId: seriesId,
      } as any).then(() => { sent += 1; }).catch(() => undefined);
    }
    return sent;
  }
  /**
   * Public opt-in for new-episode email updates. Email addresses are stored normalized,
   * never returned by public reads, and one address can subscribe once per series.
   */
  async subscribeByEmail(seriesId: number, rawEmail: unknown, episodePostId?: unknown) {
    if (!(await this.ready())) throw new NotFoundException(SERIES_TEXT.missing);
    const email = String(rawEmail ?? '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Weka barua pepe sahihi.');
    }
    const [series] = await this.db.query(
      `SELECT id FROM public.content_series WHERE id = $1::int AND status = 'published'`,
      [seriesId],
    );
    if (!series) throw new NotFoundException(SERIES_TEXT.missing);
    let episodeId: number | null = null;
    if (episodePostId !== undefined && episodePostId !== null && episodePostId !== '') {
      episodeId = Number(episodePostId);
      if (!Number.isSafeInteger(episodeId) || episodeId <= 0) throw new BadRequestException('Sehemu si sahihi.');
      const [episode] = await this.db.query(
        `SELECT e."postId" FROM public.content_series_episode e
           JOIN public.business_feed_item x ON x.id = e."postId"
          WHERE e."seriesId" = $1::int AND e."postId" = $2::int AND ${PUBLIC_TO_GUESTS('x')}`,
        [seriesId, episodeId],
      );
      if (!episode) throw new NotFoundException(SERIES_TEXT.missing);
    }
    await this.db.query(
      `INSERT INTO public.content_series_email_subscription
         ("seriesId", email, "lastSeenEpisodePostId", status, "consentedAt", "createdAt", "updatedAt")
       VALUES ($1::int, $2::varchar, $3::int, 'active', now(), now(), now())
       ON CONFLICT ("seriesId", email) DO UPDATE
         SET "lastSeenEpisodePostId" = COALESCE(EXCLUDED."lastSeenEpisodePostId", content_series_email_subscription."lastSeenEpisodePostId"),
             status = 'active', "consentedAt" = now(), "updatedAt" = now()`,
      [seriesId, email, episodeId],
    );
    return { subscribed: true };
  }

  /** Admin-only listing for Kentexa's own series email opt-ins; never used by the legacy audience importer. */
  async adminEmailSubscribers(opts: { search?: string; status?: string; page?: number; limit?: number } = {}) {
    if (!(await this.ready())) return { rows: [], total: 0, page: 1, limit: 50, counts: { total: 0, active: 0, unsubscribed: 0 } };
    const page = Math.max(1, Math.floor(Number(opts.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(opts.limit) || 50)));
    const params: any[] = [];
    const where: string[] = [];
    const search = String(opts.search || '').trim().slice(0, 254);
    if (search) { params.push('%' + search.toLowerCase() + '%'); where.push('(lower(sub.email) LIKE 
    const parsed = verifySeriesEmailToken(rawToken, process.env.JWT_SECRET || '');
    if (!parsed) return false;
    const rows = await this.db.query(
      `UPDATE public.content_series_email_subscription
          SET status = 'unsubscribed', "updatedAt" = now()
        WHERE id = $1::int AND "seriesId" = $2::int AND status <> 'unsubscribed'
        RETURNING id`,
      [parsed.subscriptionId, parsed.seriesId],
    );
    return Array.isArray(rows) && rows.length > 0;
  }


}
 + params.length + ' OR lower(s.title) LIKE 
    const parsed = verifySeriesEmailToken(rawToken, process.env.JWT_SECRET || '');
    if (!parsed) return false;
    const rows = await this.db.query(
      `UPDATE public.content_series_email_subscription
          SET status = 'unsubscribed', "updatedAt" = now()
        WHERE id = $1::int AND "seriesId" = $2::int AND status <> 'unsubscribed'
        RETURNING id`,
      [parsed.subscriptionId, parsed.seriesId],
    );
    return Array.isArray(rows) && rows.length > 0;
  }


}
 + params.length + ')'); }
    if (opts.status === 'active' || opts.status === 'unsubscribed') { params.push(opts.status); where.push('sub.status = 
    const parsed = verifySeriesEmailToken(rawToken, process.env.JWT_SECRET || '');
    if (!parsed) return false;
    const rows = await this.db.query(
      `UPDATE public.content_series_email_subscription
          SET status = 'unsubscribed', "updatedAt" = now()
        WHERE id = $1::int AND "seriesId" = $2::int AND status <> 'unsubscribed'
        RETURNING id`,
      [parsed.subscriptionId, parsed.seriesId],
    );
    return Array.isArray(rows) && rows.length > 0;
  }


}
 + params.length); }
    const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const countRows: any[] = await this.db.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'active')::int AS active,
              COUNT(*) FILTER (WHERE status = 'unsubscribed')::int AS unsubscribed
         FROM public.content_series_email_subscription`,
    );
    const total = Number(countRows[0]?.total || 0);
    const listParams = [...params, limit, (page - 1) * limit];
    const rows: any[] = await this.db.query(
      `SELECT sub.id, sub.email, sub.status, sub."consentedAt", sub."createdAt", sub."updatedAt",
              s.id AS "seriesId", s.title AS "seriesTitle"
         FROM public.content_series_email_subscription sub
         JOIN public.content_series s ON s.id = sub."seriesId"
         ${clause}
        ORDER BY sub."createdAt" DESC, sub.id DESC
        LIMIT ${listParams.length - 1} OFFSET ${listParams.length}`,
      listParams,
    );
    return { rows, total, page, limit, counts: { total, active: Number(countRows[0]?.active || 0), unsubscribed: Number(countRows[0]?.unsubscribed || 0) } };
  }

  async unsubscribeByEmailToken(rawToken: unknown): Promise<boolean> {
    const parsed = verifySeriesEmailToken(rawToken, process.env.JWT_SECRET || '');
    if (!parsed) return false;
    const rows = await this.db.query(
      `UPDATE public.content_series_email_subscription
          SET status = 'unsubscribed', "updatedAt" = now()
        WHERE id = $1::int AND "seriesId" = $2::int AND status <> 'unsubscribed'
        RETURNING id`,
      [parsed.subscriptionId, parsed.seriesId],
    );
    return Array.isArray(rows) && rows.length > 0;
  }


}
