import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';
import {
  ENABLED_RULES, RuleKey, Suggestion, Summary, WINDOW_DAYS, SUGGESTION_COOLDOWN_DAYS, pickSuggestion,
} from './suggestion-rules';

const SURFACES = new Set(['workspace']);

/**
 * Suggestions for one person, from their own activity only. Read-only except for the dismissal
 * and the shown/dismissed activity events. Any failure returns no suggestion; nothing blocks.
 */
@Injectable()
export class SuggestionsService {
  private readonly logger = new Logger('Suggestions');

  constructor(
    private readonly db: DataSource,
    @Optional() private readonly activity?: ActivityEventService,
  ) {}

  async forMe(userId: number, surface: string): Promise<Suggestion | null> {
    if (!SURFACES.has(surface)) return null;
    try {
      const summary = await this.summary(userId);
      const dismissedRows: Array<{ ruleKey: string; scopeId: string }> = await this.db.query(
        `SELECT "ruleKey", "scopeId" FROM public.suggestion_dismissals
          WHERE "userId" = $1 AND "dismissedAt" > NOW() - ($2::int * INTERVAL '1 day')`,
        [userId, SUGGESTION_COOLDOWN_DAYS],
      );
      const dismissed = new Set(dismissedRows.map((r) => `${r.ruleKey}:${r.scopeId}`));
      const suggestion = pickSuggestion(summary, dismissed);
      if (suggestion) {
        await this.activity?.record({
          eventType: 'SUGGESTION_SHOWN', category: ActivityCategory.SOCIAL,
          actorId: userId, targetType: 'suggestion',
          metadata: { ruleKey: suggestion.ruleKey, scopeId: suggestion.scopeId, surface },
        });
      }
      return suggestion;
    } catch (err: any) {
      this.logger.warn(`suggestions unavailable: ${err?.message || err}`);
      return null;
    }
  }

  async dismiss(userId: number, ruleKey: string, scopeId: string): Promise<void> {
    if (!(ENABLED_RULES as readonly string[]).includes(ruleKey)) throw new Error('unknown rule');
    const scope = String(scopeId || '').slice(0, 80);
    await this.db.query(
      `INSERT INTO public.suggestion_dismissals ("userId", "ruleKey", "scopeId", "dismissedAt")
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT ("userId", "ruleKey", "scopeId") DO UPDATE SET "dismissedAt" = NOW()`,
      [userId, ruleKey, scope],
    );
    await this.activity?.record({
      eventType: 'SUGGESTION_DISMISSED', category: ActivityCategory.SOCIAL,
      actorId: userId, targetType: 'suggestion',
      metadata: { ruleKey, scopeId: scope },
    });
  }

  private async summary(userId: number): Promise<Summary> {
    const topics = await this.db.query(
      `SELECT x.topic, COUNT(*)::int AS posts FROM public.business_feed_item x
        WHERE x."businessId" = $1 AND x.topic IS NOT NULL AND x.status::text = 'published'
          AND x."createdAt" > NOW() - ($2::int * INTERVAL '1 day')
        GROUP BY x.topic`,
      [userId, WINDOW_DAYS],
    );
    const topicKeys = topics.map((t: any) => t.topic);
    const labelRows = topicKeys.length
      ? await this.db.query(`SELECT key, label FROM public.feed_topic WHERE key = ANY($1)`, [topicKeys])
      : [];
    const communities = topicKeys.length
      ? await this.db.query(
          `SELECT id, name, "topicKey" FROM public.community WHERE status = 'active' AND "topicKey" = ANY($1)`,
          [topicKeys],
        )
      : [];
    const seriesRows = topicKeys.length
      ? await this.db.query(
          `SELECT DISTINCT st."topicKey" FROM public.content_series_topic st
             JOIN public.content_series s ON s.id = st."seriesId"
            WHERE s."ownerUserId" = $1 AND st."topicKey" = ANY($2)`,
          [userId, topicKeys],
        )
      : [];
    const [counts] = await this.db.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE (jsonb_typeof(x.media) = 'array' AND jsonb_array_length(x.media) > 0) OR x."imageUrl" IS NOT NULL)::int AS "withPhoto"
         FROM public.business_feed_item x
        WHERE x."businessId" = $1 AND x.status::text = 'published'`,
      [userId],
    );
    return {
      topics: topics.map((t: any) => ({ topic: t.topic, posts: Number(t.posts) })),
      topicLabels: Object.fromEntries(labelRows.map((r: any) => [r.key, r.label])),
      communities: communities.map((c: any) => ({ id: c.id, name: c.name, topicKey: c.topicKey })),
      seriesTopics: seriesRows.map((r: any) => r.topicKey),
      postsWithPhoto: Number(counts?.withPhoto || 0),
      postsTotal: Number(counts?.total || 0),
    };
  }
}
