import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';
import {
  ENABLED_RULES, RuleKey, Suggestion, Summary, WINDOW_DAYS, SUGGESTION_COOLDOWN_DAYS, UNANSWERED_HOURS, pickSuggestion,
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

  private async commerceSummary(userId: number): Promise<Partial<Summary>> {
    const [u] = await this.db.query(
      `SELECT "storeWhatsApp", "businessLocation",
              (SELECT COUNT(*)::int FROM public.product p WHERE p."sellerId" = $1 AND p."isActive" = true) AS products,
              (SELECT COUNT(*)::int FROM public.service_ad sa WHERE sa."providerId" = $1 AND sa.status::text = 'active') AS services
         FROM public."user" WHERE id = $1`, [userId]).catch(() => []);
    const products = await this.db.query(
      `SELECT id, name, "basePrice", images, stock FROM public.product
        WHERE "sellerId" = $1 AND "isActive" = true ORDER BY "updatedAt" DESC LIMIT 50`, [userId]).catch(() => []);
    const services = await this.db.query(
      `SELECT id, title, price, "priceType"::text AS "priceType" FROM public.service_ad
        WHERE "providerId" = $1 AND status::text = 'active' ORDER BY "updatedAt" DESC LIMIT 50`, [userId]).catch(() => []);
    // Checked in code, not SQL, so the image column type does not matter.
    const productsNeedingDetails = products
      .map((p: any) => ({ id: Number(p.id), name: String(p.name || 'bidhaa'), noPrice: !(Number(p.basePrice) > 0), noPhoto: !(Array.isArray(p.images) && p.images.length > 0) }))
      .filter((p) => p.noPrice || p.noPhoto)
      .slice(0, 5);
    const lowStock = products
      .map((p: any) => ({ id: Number(p.id), name: String(p.name || 'bidhaa'), stock: Number(p.stock) }))
      .filter((p) => p.stock >= 1 && p.stock <= 2)
      .slice(0, 5);
    const servicesNeedingPrice = services
      .filter((sv: any) => ['per_hour', 'per_job', 'per_day'].includes(sv.priceType) && !(Number(sv.price) > 0))
      .map((sv: any) => ({ id: Number(sv.id), title: String(sv.title || 'huduma') }))
      .slice(0, 5);
    return {
      commerce: {
        products: Number(u?.products || 0),
        services: Number(u?.services || 0),
        hasStoreWhatsApp: !!String(u?.storeWhatsApp || '').trim(),
        hasStoreLocation: !!String(u?.businessLocation || '').trim(),
      },
      productsNeedingDetails,
      lowStock,
      servicesNeedingPrice,
    };
  }

  /** Open conversations where the customer wrote last and nobody has replied for UNANSWERED_HOURS. */
  private async unansweredSummary(userId: number): Promise<{ unanswered: { conversationId: number }[] }> {
    const convs = await this.db.query(
      `SELECT c.id FROM public.conversation c
        WHERE c."sellerId" = $1 AND c.status::text IN ('open', 'pending')
          AND c."lastMessageAt" IS NOT NULL
          AND c."lastMessageAt" < NOW() - ($2::int * INTERVAL '1 hour')
        ORDER BY c."lastMessageAt" ASC LIMIT 20`,
      [userId, UNANSWERED_HOURS],
    ).catch(() => []);
    if (!convs.length) return { unanswered: [] };
    const ids = convs.map((c: any) => Number(c.id));
    // Only ids, sender type and time are read here, never the message text.
    const last = await this.db.query(
      `SELECT DISTINCT ON (m."conversationId") m."conversationId" AS "conversationId", m."senderType"::text AS "senderType", m."createdAt"
         FROM public.conversation_message m WHERE m."conversationId" = ANY($1)
        ORDER BY m."conversationId", m."createdAt" DESC, m.id DESC`,
      [ids],
    ).catch(() => []);
    const cutoff = Date.now() - UNANSWERED_HOURS * 3600_000;
    const unanswered = last
      .filter((m: any) => m.senderType === 'customer' && new Date(m.createdAt).getTime() < cutoff)
      .map((m: any) => ({ conversationId: Number(m.conversationId) }))
      .slice(0, 5);
    return { unanswered };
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
    const commerce = await this.commerceSummary(userId);
    const messaging = await this.unansweredSummary(userId);
    return {
      ...commerce,
      ...messaging,
      topics: topics.map((t: any) => ({ topic: t.topic, posts: Number(t.posts) })),
      topicLabels: Object.fromEntries(labelRows.map((r: any) => [r.key, r.label])),
      communities: communities.map((c: any) => ({ id: c.id, name: c.name, topicKey: c.topicKey })),
      seriesTopics: seriesRows.map((r: any) => r.topicKey),
      postsWithPhoto: Number(counts?.withPhoto || 0),
      postsTotal: Number(counts?.total || 0),
    };
  }
}
