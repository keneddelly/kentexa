import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { LiveRoomGateway } from './live-room.gateway';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';
import { LiveStatus, canGoLive, canMoveStatus, cleanLiveDescription, cleanLiveTitle, isLiveStatus, validEventTimes } from './live-discussion-rules';

export interface CreateLiveInput {
  postId: number;
  title: unknown;
  description?: unknown;
  categorySlug: unknown;
  startsAt?: string | null;
  endsAt?: string | null;
  communityId?: number | null;
  eventDetails?: Record<string, unknown> | null;
}

/**
 * Live Discussions (owner approved 2026-12-13). A discussion wraps an existing published public post;
 * its comments, reactions and polls stay on that post. Only published, public posts are ever shown.
 * Lifecycle is set by people; nothing is fetched from outside.
 */
@Injectable()
export class LiveDiscussionsService {
  constructor(
    private readonly db: DataSource,
    @Optional() private readonly activityEvents?: ActivityEventService,
    @Optional() private readonly liveRoom?: LiveRoomGateway,
  ) {}

  private readonly logger = new Logger(LiveDiscussionsService.name);

  /**
   * A locked live discussion takes no new comments (owner approved 2026-12-14). Fails open on a
   * read error, so a database hiccup never blocks comments on ordinary posts.
   */
  async isPostLocked(postId: number): Promise<boolean> {
    try {
      const rows = await this.db.query(`SELECT "isLocked", status FROM public.live_discussion WHERE "postId" = $1 LIMIT 1`, [postId]);
      return rows[0]?.isLocked === true || rows[0]?.status === 'ended';
    } catch {
      return false;
    }
  }

  private event(eventType: string, actorId: number | null, targetId: number, metadata: Record<string, unknown> = {}) {
    try {
      this.activityEvents?.record({
        eventType, category: ActivityCategory.CONTENT, actorId, actorType: actorId ? 'user' : 'system',
        targetType: 'live_discussion', targetId, metadata, visibility: 'system', severity: 'info',
      } as any)?.catch?.(() => undefined);
    } catch { /* recording never blocks the action */ }
  }

  async categories() {
    return this.db.query(
      `SELECT slug, label_en AS "labelEn", label_sw AS "labelSw", label_fr AS "labelFr"
         FROM public.live_discussion_category WHERE is_active = true ORDER BY sort_order, slug`);
  }

  /** Public list, newest first. Guests see only published, public posts. Archived hidden unless asked. */
  async list(opts: { status?: string; category?: string; cursor?: number; limit?: number } = {}) {
    const limit = Math.min(Math.max(Number(opts.limit) || 20, 1), 50);
    const params: unknown[] = [];
    const where: string[] = [
      `p.status = 'published'`, `p.visibility = 'public'`,
    ];
    if (opts.status) {
      if (!isLiveStatus(opts.status)) throw new BadRequestException('BAD_STATUS');
      params.push(opts.status);
      where.push(`d.status = $${params.length}`);
    } else {
      where.push(`d.status <> 'archived'`);
    }
    if (opts.category) {
      params.push(opts.category);
      where.push(`d."categorySlug" = $${params.length}`);
    }
    if (opts.cursor) {
      params.push(Number(opts.cursor));
      where.push(`d.id < $${params.length}`);
    }
    params.push(limit);
    return this.db.query(
      `SELECT d.id, d.title, d.description, d."categorySlug", d.status, d."startsAt", d."endsAt",
              d."communityId", d."eventDetails", d."isLocked", d."postId", d."organiserUserId"
         FROM public.live_discussion d
         JOIN public.business_feed_item p ON p.id = d."postId"
        WHERE ${where.join(' AND ')}
        ORDER BY d.id DESC
        LIMIT $${params.length}`,
      params);
  }

  async get(id: number) {
    const [row] = await this.db.query(
      `SELECT d.id, d.title, d.description, d."categorySlug", d.status, d."startsAt", d."endsAt",
              d."communityId", d."eventDetails", d."isLocked", d."postId", d."organiserUserId"
         FROM public.live_discussion d
         JOIN public.business_feed_item p ON p.id = d."postId"
        WHERE d.id = $1 AND p.status = 'published' AND p.visibility = 'public'`, [id]);
    if (!row) throw new NotFoundException('LIVE_NOT_FOUND');
    return row;
  }

  async create(input: CreateLiveInput, actorId: number) {
    const title = cleanLiveTitle(input.title);
    const description = cleanLiveDescription(input.description);
    const categorySlug = typeof input.categorySlug === 'string' ? input.categorySlug : '';
    const [category] = await this.db.query(
      `SELECT slug FROM public.live_discussion_category WHERE slug = $1 AND is_active = true`, [categorySlug]);
    if (!category) throw new BadRequestException('BAD_CATEGORY');

    const [post] = await this.db.query(
      `SELECT id FROM public.business_feed_item WHERE id = $1 AND status = 'published'`, [input.postId]);
    if (!post) throw new NotFoundException('POST_NOT_FOUND');

    const startsAt = input.startsAt ? new Date(input.startsAt) : null;
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if ((startsAt && isNaN(startsAt.getTime())) || (endsAt && isNaN(endsAt.getTime()))) throw new BadRequestException('BAD_TIME');
    if (!validEventTimes(startsAt, endsAt)) throw new BadRequestException('BAD_TIME_ORDER');

    const [row] = await this.db.query(
      `INSERT INTO public.live_discussion
         ("postId", "organiserUserId", title, description, "categorySlug", status, "startsAt", "endsAt", "communityId", "eventDetails")
       VALUES ($1, $2, $3, $4, $5, 'upcoming', $6, $7, $8, $9)
       RETURNING id`,
      [input.postId, actorId, title, description, categorySlug, startsAt, endsAt,
        input.communityId ?? null, input.eventDetails ? JSON.stringify(input.eventDetails) : null]);
    this.event('LIVE_DISCUSSION_CREATED', actorId, row.id, { postId: input.postId, categorySlug });
    return this.get(row.id);
  }

  /**
   * A creator starts a discussion on one of their OWN posts. Rule (owner 2026-12-14): verified, and
   * either 500 followers or approved by a Kentexa admin. A creator's discussion starts as upcoming;
   * admins move its status for now. Any lookup that fails counts as not allowed.
   */
  async createAsCreator(input: CreateLiveInput, actorId: number) {
    const [verified] = await this.db.query(
      `SELECT 1 AS ok FROM public.identity_profile WHERE "userId" = $1::int AND status::text = 'verified' LIMIT 1`, [actorId])
      .catch(() => [null]);
    const [fol] = await this.db.query(
      `SELECT COUNT(*)::int AS n FROM public.follow WHERE "sellerId" = $1::int`, [actorId]).catch(() => [{ n: 0 }]);
    const [appr] = await this.db.query(
      `SELECT 1 AS ok FROM public.live_creator_approval WHERE "userId" = $1::int`, [actorId]).catch(() => [null]);
    if (!canGoLive({ verified: Boolean(verified), followers: Number(fol?.n || 0), approved: Boolean(appr) })) {
      throw new ForbiddenException('NOT_ELIGIBLE');
    }
    const [own] = await this.db.query(
      `SELECT id FROM public.business_feed_item WHERE id = $1 AND "businessId" = $2::int`, [input.postId, actorId]);
    if (!own) throw new ForbiddenException('NOT_YOUR_POST');
    return this.create(input, actorId);
  }

  /**
   * Admin picks the account to approve by name or phone (owner 2026-12-15): the list holds real
   * accounts only, and the approval is saved against the account's own id.
   */
  async findUsersForApproval(query: unknown): Promise<{ id: number; name: string | null; phone: string | null }[]> {
    const q = typeof query === 'string' ? query.trim().slice(0, 60) : '';
    if (q.length < 2) return [];
    const pattern = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    return this.db.query(
      `SELECT id, name, phone FROM public."user"
        WHERE name ILIKE $1 OR phone ILIKE $1
        ORDER BY name NULLS LAST, id
        LIMIT 10`,
      [pattern]);
  }

  /**
   * Moves discussions along their times (owner approved 2026-12-16): upcoming becomes active at its
   * start, and any open discussion becomes ended once its end time has passed. Ended rooms refuse comments.
   */
  @Cron('* * * * *', { name: 'live-discussion-clock' })
  async tickClock(): Promise<void> {
    try {
      const starting: { id: number; postId: number }[] = await this.db.query(
        `SELECT id, "postId" FROM public.live_discussion
          WHERE status = 'upcoming' AND "startsAt" IS NOT NULL AND "startsAt" <= now()
            AND ("endsAt" IS NULL OR "endsAt" > now())`);
      const ending: { id: number; postId: number }[] = await this.db.query(
        `SELECT id, "postId" FROM public.live_discussion
          WHERE status IN ('upcoming', 'active') AND "endsAt" IS NOT NULL AND "endsAt" <= now()`);
      if (starting.length) {
        await this.db.query(
          `UPDATE public.live_discussion SET status = 'active', "updatedAt" = now() WHERE id = ANY($1::int[])`,
          [starting.map((r) => r.id)]);
      }
      if (ending.length) {
        await this.db.query(
          `UPDATE public.live_discussion SET status = 'ended', "updatedAt" = now() WHERE id = ANY($1::int[])`,
          [ending.map((r) => r.id)]);
      }
      for (const r of [...starting, ...ending]) this.liveRoom?.announceDetails(Number(r.postId));
    } catch (err) {
      this.logger.warn(`live clock: ${(err as Error)?.message}`);
    }
  }

  /**
   * The organiser (or an admin) sets what a new visitor sees at the top of the room: the cover image,
   * one plain summary line and the score. Kept in the existing free-form eventDetails field, so no
   * migration is needed (owner approved 2026-12-15).
   */
  async updateDetails(id: number, input: Record<string, unknown>, actorId: number, actorIsAdmin: boolean) {
    const [row] = await this.db.query(
      `SELECT "organiserUserId", "eventDetails", "postId" FROM public.live_discussion WHERE id = $1`, [id]);
    if (!row) throw new NotFoundException('LIVE_NOT_FOUND');
    if (!actorIsAdmin && Number(row.organiserUserId) !== Number(actorId)) throw new ForbiddenException('NOT_ORGANISER');
    const d = cleanDetails(input);
    const merged = { ...(row.eventDetails || {}), ...d };
    await this.db.query(
      `UPDATE public.live_discussion SET "eventDetails" = $2::jsonb, "updatedAt" = now() WHERE id = $1`,
      [id, JSON.stringify(merged)]);
    this.event('LIVE_DISCUSSION_DETAILS_UPDATED', actorId, id, {});
    this.liveRoom?.announceDetails(Number(row.postId));
    return this.get(id);
  }

  /** Admins approve or revoke a creator to go live (owner decision 2026-12-14). */
  async setCreatorApproval(userId: number, approved: boolean, actorId: number) {
    // Only a real account can be approved (owner 2026-12-15): an unknown id is refused, not saved.
    if (approved) {
      const [account] = await this.db.query(`SELECT id FROM public."user" WHERE id = $1::int`, [userId]);
      if (!account) throw new NotFoundException('USER_NOT_FOUND');
      await this.db.query(
        `INSERT INTO public.live_creator_approval ("userId", "approvedByUserId", "approvedAt")
         VALUES ($1::int, $2::int, now())
         ON CONFLICT ("userId") DO UPDATE SET "approvedByUserId" = EXCLUDED."approvedByUserId", "approvedAt" = now()`,
        [userId, actorId]);
    } else {
      await this.db.query(`DELETE FROM public.live_creator_approval WHERE "userId" = $1::int`, [userId]);
    }
    this.event(approved ? 'LIVE_CREATOR_APPROVED' : 'LIVE_CREATOR_REVOKED', actorId, userId, {});
    return { userId, approved };
  }

  async setStatus(id: number, to: unknown, actorId: number) {
    if (!isLiveStatus(to)) throw new BadRequestException('BAD_STATUS');
    const [row] = await this.db.query(`SELECT status FROM public.live_discussion WHERE id = $1`, [id]);
    if (!row) throw new NotFoundException('LIVE_NOT_FOUND');
    const from = row.status as LiveStatus;
    if (!canMoveStatus(from, to)) throw new BadRequestException('BAD_TRANSITION');
    await this.db.query(
      `UPDATE public.live_discussion SET status = $2, "updatedAt" = now() WHERE id = $1`, [id, to]);
    const [after] = await this.db.query(`SELECT "postId" FROM public.live_discussion WHERE id = $1`, [id]);
    this.liveRoom?.announceDetails(Number(after?.postId));
    this.event('LIVE_DISCUSSION_STATUS', actorId, id, { from, to });
    return this.get(id);
  }

  async setLock(id: number, locked: boolean, actorId: number) {
    const result = await this.db.query(
      `UPDATE public.live_discussion
          SET "isLocked" = $2, "lockedByUserId" = $3, "updatedAt" = now()
        WHERE id = $1 RETURNING id`, [id, locked, locked ? actorId : null]);
    if (!result.length) throw new NotFoundException('LIVE_NOT_FOUND');
    this.event(locked ? 'LIVE_DISCUSSION_LOCKED' : 'LIVE_DISCUSSION_UNLOCKED', actorId, id, {});
    return this.get(id);
  }
}

/** Only plain, bounded fields reach the room: a cover link, one summary line and a score. */
function cleanDetails(input: Record<string, unknown>): Record<string, unknown> {
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const out: Record<string, unknown> = {};
  const cover = text(input.coverImageUrl, 500);
  if (cover) {
    if (!/^(https:\/\/|\/)/.test(cover)) throw new BadRequestException('BAD_COVER');
    out.coverImageUrl = cover;
  } else if (input.coverImageUrl === null || input.coverImageUrl === '') {
    out.coverImageUrl = null;
  }
  if ('summary' in input) out.summary = text(input.summary, 200) || null;
  // Category details for non-football rooms: up to three short lines, labelled by the category.
  if (Array.isArray(input.facts)) {
    out.facts = input.facts.slice(0, 3).map((f) => text(f, 80));
  }
  if (input.score && typeof input.score === 'object') {
    const sc = input.score as Record<string, unknown>;
    const n = (v: unknown) => {
      const x = Number(v);
      return Number.isInteger(x) && x >= 0 && x <= 99 ? x : 0;
    };
    out.score = {
      homeName: text(sc.homeName, 30) || null,
      awayName: text(sc.awayName, 30) || null,
      home: n(sc.home),
      away: n(sc.away),
      minute: text(sc.minute, 10) || null,
      note: text(sc.note, 160) || null,
    };
  }
  return out;
}
