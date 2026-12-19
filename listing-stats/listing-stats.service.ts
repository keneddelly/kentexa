import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ListingType } from './listing-stats.entities';

const VISITOR_RE = /^[A-Za-z0-9_-]{8,64}$/;
const TABLE: Record<ListingType, { table: string; owner: string }> = {
  classified: { table: 'classified', owner: '"sellerId"' },
  service: { table: 'service_ad', owner: '"providerId"' },
};

/**
 * Listing performance for classifieds and service ads: views, unique viewers, inquiries
 * (conversations opened about the listing) and messages. Views are recorded per day; inquiries
 * and messages are counted from the conversation tables, so nothing is double-recorded.
 */
@Injectable()
export class ListingStatsService {
  private readonly logger = new Logger(ListingStatsService.name);

  constructor(private readonly ds: DataSource) {}

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private since(days: number): string {
    return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  }

  /** Counts a view. Never throws: a stats failure must not break the listing page. */
  recordView(listingType: ListingType, listingId: number, req?: any): void {
    this.track(listingType, listingId, req).catch((err) => {
      this.logger.warn(`listing view not recorded: ${err?.message ?? err}`);
    });
  }

  private async track(listingType: ListingType, listingId: number, req?: any): Promise<void> {
    if (!listingId) return;
    const day = this.today();
    await this.ds.query(
      `INSERT INTO listing_daily_stat ("listingType","listingId",day,views,"uniqueViews")
       VALUES ($1,$2,$3,1,0)
       ON CONFLICT ("listingType","listingId",day) DO UPDATE SET views = listing_daily_stat.views + 1`,
      [listingType, listingId, day],
    );
    const userId = req?.user?.id ?? null;
    const header = req?.headers?.['x-kx-visitor'];
    const subject = userId ? `u:${userId}`
      : typeof header === 'string' && VISITOR_RE.test(header) ? `v:${header}` : null;
    if (!subject) return;
    const seen = await this.ds.query(
      `INSERT INTO listing_view_seen ("listingType","listingId",day,"subjectKey")
       VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,
      [listingType, listingId, day, subject],
    );
    if (seen.length) {
      await this.ds.query(
        `UPDATE listing_daily_stat SET "uniqueViews" = "uniqueViews" + 1
         WHERE "listingType"=$1 AND "listingId"=$2 AND day=$3`,
        [listingType, listingId, day],
      );
    }
  }

  private async ownerOf(listingType: ListingType, listingId: number): Promise<number | null> {
    const t = TABLE[listingType];
    const rows = await this.ds.query(`SELECT ${t.owner} AS owner FROM ${t.table} WHERE id=$1`, [listingId]);
    if (!rows.length) throw new NotFoundException('Listing not found');
    return rows[0].owner == null ? null : Number(rows[0].owner);
  }

  /** Totals and daily history for one listing. Owner or admin only. */
  /** Public count of views for one listing: a number, nothing about who viewed it. */
  async publicViews(type: ListingType, id: number): Promise<{ views: number }> {
    const [r] = await this.ds.query(
      `SELECT COALESCE(SUM(views), 0)::int AS views FROM listing_daily_stat WHERE "listingType" = $1 AND "listingId" = $2`,
      [type, id],
    );
    return { views: Number(r?.views || 0) };
  }

  async detail(user: { id: number; role?: string }, listingType: ListingType, listingId: number, days: number) {
    const owner = await this.ownerOf(listingType, listingId);
    const isAdmin = user.role === 'admin';
    if (!isAdmin && owner !== user.id) throw new ForbiddenException('Not your listing');
    const from = this.since(days);
    const totals = await this.totals(listingType, listingId, from);
    const daily = await this.ds.query(
      `SELECT day::text AS day, views, "uniqueViews" FROM listing_daily_stat
       WHERE "listingType"=$1 AND "listingId"=$2 AND day >= $3::date ORDER BY day`,
      [listingType, listingId, from],
    );
    return { listingType, listingId, days, ...totals, daily };
  }

  private async totals(listingType: ListingType, listingId: number, from: string) {
    const [v] = await this.ds.query(
      `SELECT COALESCE(SUM(views),0)::int AS views, COALESCE(SUM("uniqueViews"),0)::int AS "uniqueViews"
       FROM listing_daily_stat WHERE "listingType"=$1 AND "listingId"=$2 AND day >= $3::date`,
      [listingType, listingId, from],
    );
    const [c] = await this.ds.query(
      `SELECT COUNT(*)::int AS inquiries FROM conversation
       WHERE "linkedContextType"=$1 AND "linkedContextId"=$2 AND "createdAt" >= $3::date`,
      [listingType, listingId, from],
    );
    const [m] = await this.ds.query(
      `SELECT COUNT(msg.id)::int AS messages FROM conversation_message msg
       JOIN conversation cv ON cv.id = msg.conversation_id
       WHERE cv."linkedContextType"=$1 AND cv."linkedContextId"=$2 AND msg."createdAt" >= $3::date`,
      [listingType, listingId, from],
    );
    return { views: v.views, uniqueViews: v.uniqueViews, inquiries: c.inquiries, messages: m.messages };
  }

  /** Every listing the person owns, with 30-day (or chosen) totals. */
  async mine(userId: number, listingType: ListingType, days: number) {
    const t = TABLE[listingType];
    const from = this.since(days);
    const rows = await this.ds.query(
      `SELECT l.id, l.title,
         COALESCE(SUM(s.views),0)::int AS views,
         COALESCE(SUM(s."uniqueViews"),0)::int AS "uniqueViews",
         (SELECT COUNT(*)::int FROM conversation cv
            WHERE cv."linkedContextType"=$3 AND cv."linkedContextId"=l.id AND cv."createdAt" >= $2::date) AS inquiries,
         (SELECT COUNT(msg.id)::int FROM conversation_message msg
            JOIN conversation cv ON cv.id = msg.conversation_id
            WHERE cv."linkedContextType"=$3 AND cv."linkedContextId"=l.id AND msg."createdAt" >= $2::date) AS messages
       FROM ${t.table} l
       LEFT JOIN listing_daily_stat s ON s."listingType"=$3 AND s."listingId"=l.id AND s.day >= $2::date
       WHERE l.${t.owner}=$1
       GROUP BY l.id, l.title
       ORDER BY views DESC
       LIMIT 100`,
      [userId, from, listingType],
    );
    return { listingType, days, items: rows };
  }

  /** Platform totals and top listings for admins. Counts only, no people. */
  async overview(days: number) {
    const from = this.since(days);
    const [v] = await this.ds.query(
      `SELECT COALESCE(SUM(views),0)::int AS views, COALESCE(SUM("uniqueViews"),0)::int AS "uniqueViews"
       FROM listing_daily_stat WHERE day >= $1::date`, [from]);
    const [c] = await this.ds.query(
      `SELECT COUNT(*)::int AS inquiries FROM conversation
       WHERE "linkedContextType" IN ('classified','service') AND "createdAt" >= $1::date`, [from]);
    const [m] = await this.ds.query(
      `SELECT COUNT(msg.id)::int AS messages FROM conversation_message msg
       JOIN conversation cv ON cv.id = msg.conversation_id
       WHERE cv."linkedContextType" IN ('classified','service') AND msg."createdAt" >= $1::date`, [from]);
    const top = await this.ds.query(
      `SELECT s."listingType", s."listingId", SUM(s.views)::int AS views, SUM(s."uniqueViews")::int AS "uniqueViews"
       FROM listing_daily_stat s WHERE s.day >= $1::date
       GROUP BY s."listingType", s."listingId" ORDER BY views DESC LIMIT 10`, [from]);
    return { days, views: v.views, uniqueViews: v.uniqueViews, inquiries: c.inquiries, messages: m.messages, top };
  }
}
