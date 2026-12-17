import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { Repository } from 'typeorm';
import { BehaviourEvent } from './entities/behaviour-event.entity';
import { BehaviourDailySummary } from './entities/behaviour-daily-summary.entity';

const TOP_SEARCHES = 50;

const RETENTION_DAYS = 90;
export const VISITOR_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Records what people view and search (recommendations spec, 2026-12-07). Recording is
 * fire-and-forget: it never slows down or breaks the real request.
 */
@Injectable()
export class BehaviourService {
  private readonly logger = new Logger(BehaviourService.name);

  constructor(
    @InjectRepository(BehaviourEvent) private readonly repo: Repository<BehaviourEvent>,
    @InjectRepository(BehaviourDailySummary) private readonly summaries: Repository<BehaviourDailySummary>,
  ) {}

  recordView(req: any, targetType: string, targetId: number): void {
    if (!Number.isInteger(targetId) || targetId <= 0) return;
    this.write({ kind: 'VIEW', targetType, targetId, query: null, resultCount: null }, req);
  }

  recordSearch(req: any, query: string, resultCount: number, targetType = 'profile'): void {
    const text = String(query ?? '').trim().slice(0, 200);
    if (!text) return;
    this.write({ kind: 'SEARCH', targetType, targetId: null, query: text, resultCount: Number(resultCount) || 0 }, req);
  }

  /**
   * Guest history becomes the signed-in person's history on the same device: every guest
   * event with this visitor id, not yet claimed, is attached to the user and the visitor id
   * is cleared. Safe to call repeatedly.
   */
  async claimVisitor(userId: number, visitorId: string): Promise<number> {
    if (!userId || !VISITOR_RE.test(visitorId ?? '')) return 0;
    try {
      const res = await this.repo.createQueryBuilder()
        .update(BehaviourEvent)
        .set({ userId, visitorId: null })
        .where('"visitorId" = :visitorId AND "userId" IS NULL', { visitorId })
        .execute();
      await this.repo.manager.query(
        `UPDATE public.recommendation_impression SET user_id = $1, visitor_id = NULL
          WHERE visitor_id = $2 AND user_id IS NULL`, [userId, visitorId],
      ).catch(() => []); // The recommendations migration may not be deployed yet.
      return res.affected ?? 0;
    } catch (err) {
      // Guest history is optional: if the behaviour table is not migrated yet, the sign-in
      // flow must not fail. Logged once per call so it stays visible in the logs.
      this.logger.warn(`guest history not claimed: ${(err as Error)?.message ?? err}`);
      return 0;
    }
  }

  private write(data: Partial<BehaviourEvent>, req: any): void {
    const userId = req?.user?.id ?? null;
    const header = req?.headers?.['x-kx-visitor'];
    const visitorId = !userId && typeof header === 'string' && VISITOR_RE.test(header) ? header : null;
    this.repo.insert({ ...data, userId, visitorId } as any).catch((err) => {
      this.logger.warn(`behaviour event not saved: ${err?.message ?? err}`);
    });
  }

  /** Raw events older than 90 days are removed every night; daily summaries are kept (later step). */
  @Cron('20 3 * * *')
  async purgeOld(): Promise<number> {
    const res = await this.repo.createQueryBuilder()
      .delete()
      .where(`"createdAt" < now() - (:days * interval '1 day')`, { days: RETENTION_DAYS })
      .execute();
    return res.affected ?? 0;
  }

  /** Yesterday's (UTC) events summarised per person or guest, at 03:40 every night. */
  @Cron('40 3 * * *')
  async summarizeYesterday(): Promise<number> {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return this.summarizeDay(yesterday);
  }

  /**
   * Rebuilds the summary rows for one UTC day from raw events. Safe to re-run: rows for the
   * day are overwritten, never duplicated. Includes follows and community joins (step 4).
   */
  async summarizeDay(day: string): Promise<number> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 0;
    const start = new Date(`${day}T00:00:00.000Z`);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

    const raw: Array<{ subjectKey: string; userId: number | null; visitorId: string | null; kind: string;
      targetType: string | null; targetId: number | null; query: string | null; n: string }> = await this.repo
      .createQueryBuilder('e')
      .select(`CASE WHEN e."userId" IS NOT NULL THEN 'u:' || e."userId" ELSE 'v:' || e."visitorId" END`, 'subjectKey')
      .addSelect('MAX(e."userId")', 'userId')
      .addSelect('MAX(e."visitorId")', 'visitorId')
      .addSelect('e.kind', 'kind')
      .addSelect('e."targetType"', 'targetType')
      .addSelect('e."targetId"', 'targetId')
      .addSelect('e.query', 'query')
      .addSelect('COUNT(*)', 'n')
      .where('e."createdAt" >= :start AND e."createdAt" < :end', { start, end })
      .andWhere('(e."userId" IS NOT NULL OR e."visitorId" IS NOT NULL)')
      .groupBy('subjectKey')
      .addGroupBy('e.kind')
      .addGroupBy('e."targetType"')
      .addGroupBy('e."targetId"')
      .addGroupBy('e.query')
      .getRawMany();

    const bySubject = new Map<string, BehaviourDailySummary>();
    const rowFor = (subjectKey: string, userId: number | null, visitorId: string | null) => {
      let row = bySubject.get(subjectKey);
      if (!row) {
        row = Object.assign(new BehaviourDailySummary(), {
          day, subjectKey, userId, visitorId,
          viewCount: 0, kinds: {}, profileViews: {}, searchCounts: {},
          followedProfiles: [], joinedCommunities: [],
        });
        bySubject.set(subjectKey, row);
      }
      return row;
    };
    for (const r of raw) {
      const row = rowFor(r.subjectKey, r.userId ? Number(r.userId) : null, r.visitorId ?? null);
      const n = Number(r.n);
      if (r.kind === 'VIEW' && r.targetType) {
        row.viewCount += n;
        row.kinds[r.targetType] = (row.kinds[r.targetType] ?? 0) + n;
        if (r.targetType === 'profile' && r.targetId) {
          row.profileViews[String(r.targetId)] = (row.profileViews[String(r.targetId)] ?? 0) + n;
        }
      } else if (r.kind === 'SEARCH' && r.query) {
        row.searchCounts[r.query] = (row.searchCounts[r.query] ?? 0) + n;
      }
    }
    // Follows and joins made that day (people only; they are recorded against the account).
    const follows: Array<{ userId: number; commerceProfileId: number }> = await this.repo.manager.query(
      `SELECT "followerId" AS "userId", "commerceProfileId" FROM commerce_profile_follow
        WHERE "createdAt" >= $1 AND "createdAt" < $2`, [start, end]);
    for (const f of follows) {
      rowFor(`u:${f.userId}`, Number(f.userId), null).followedProfiles.push(Number(f.commerceProfileId));
    }
    const joins: Array<{ userId: number; communityId: number }> = await this.repo.manager.query(
      `SELECT "userId", "communityId" FROM community_member
        WHERE status = 'active' AND "createdAt" >= $1 AND "createdAt" < $2`, [start, end]);
    for (const j of joins) {
      rowFor(`u:${j.userId}`, Number(j.userId), null).joinedCommunities.push(Number(j.communityId));
    }
    for (const row of bySubject.values()) {
      row.followedProfiles = [...new Set(row.followedProfiles)];
      row.joinedCommunities = [...new Set(row.joinedCommunities)];
    }

    // Keep only the most searched terms per person per day.
    for (const row of bySubject.values()) {
      row.searchCounts = Object.fromEntries(
        Object.entries(row.searchCounts).sort((a, b) => b[1] - a[1]).slice(0, TOP_SEARCHES),
      );
    }

    const rows = [...bySubject.values()];
    if (rows.length === 0) return 0;
    await this.summaries.createQueryBuilder()
      .insert()
      .into(BehaviourDailySummary)
      .values(rows)
      .orUpdate(['userId', 'visitorId', 'viewCount', 'kinds', 'profileViews', 'searchCounts', 'followedProfiles', 'joinedCommunities', 'updatedAt'], ['day', 'subjectKey'])
      .execute();
    return rows.length;
  }
}
