import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { Repository } from 'typeorm';
import { BehaviourEvent } from './entities/behaviour-event.entity';

const RETENTION_DAYS = 90;
export const VISITOR_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Records what people view and search (recommendations spec, 2026-12-07). Recording is
 * fire-and-forget: it never slows down or breaks the real request.
 */
@Injectable()
export class BehaviourService {
  private readonly logger = new Logger(BehaviourService.name);

  constructor(@InjectRepository(BehaviourEvent) private readonly repo: Repository<BehaviourEvent>) {}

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
    const res = await this.repo.createQueryBuilder()
      .update(BehaviourEvent)
      .set({ userId, visitorId: null })
      .where('"visitorId" = :visitorId AND "userId" IS NULL', { visitorId })
      .execute();
    return res.affected ?? 0;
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
}
