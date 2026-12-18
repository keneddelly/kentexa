import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { answerFromKnowledge, answerFromKnowledgeIntent, detectLanguage, GuideAnswer } from './guide-answer';
import { EsterDiscoveryService } from './ester-discovery.service';
import { EsterIntentService } from './ester-intent.service';

const MAX_QUESTION = 500;
const INTERNAL_ACTION_PAGES = new Set([
  'CustomerProfile', 'MyProfile', 'Announcements', 'Home', 'Search', 'JumuiyaHome',
  'Workspace', 'MyBusinesses', 'MyServices', 'SellerDashboard', 'POS', 'Onboarding',
  'ProductDetail', 'ClassifiedDetail', 'ServiceDetail', 'CommerceProfile', 'PostDetail',
  'Community', 'Series', 'Topic', 'Tag',
]);

export interface EsterProactiveMessage {
  userId: number;
  kind: 'account' | 'announcement' | 'recommendation' | 'system';
  title: string;
  content: string;
  actionLabel?: string | null;
  actionPage?: string | null;
  actionParam?: string | null;
  actionUrl?: string | null;
  dedupeKey: string;
  sourceType: string;
  sourceId?: number | null;
}

@Injectable()
export class GuideService {
  constructor(
    private readonly db: DataSource,
    private readonly discovery: EsterDiscoveryService,
    private readonly intent: EsterIntentService,
  ) {}

  private async ensureThread(userId: number): Promise<void> {
    await this.db.query(
      `INSERT INTO public.ester_guide_thread (user_id)
       VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
  }

  /** A signed-in user can read only their own persistent Ester thread. Opening it marks incoming messages read. */
  async getThread(userId: number) {
    await this.ensureThread(userId);
    await this.db.query(
      `UPDATE public.ester_guide_message SET read_at = now()
        WHERE user_id = $1 AND sender = 'ester' AND read_at IS NULL`,
      [userId],
    );
    const [thread] = await this.db.query(
      `SELECT reminders_enabled FROM public.ester_guide_thread WHERE user_id = $1`,
      [userId],
    );
    const messages = await this.db.query(
      `SELECT id, sender, content, answered, message_kind AS "kind",
              title, action_label AS "actionLabel", action_page AS "actionPage",
              action_param AS "actionParam", action_url AS "actionUrl", metadata,
              created_at AS "createdAt", read_at AS "readAt"
         FROM public.ester_guide_message
        WHERE user_id = $1
        ORDER BY id ASC
        LIMIT 200`,
      [userId],
    );
    return { remindersEnabled: thread?.reminders_enabled !== false, messages, unreadCount: 0 };
  }

  async getUnreadCount(userId: number) {
    const [row] = await this.db.query(
      `SELECT COUNT(*)::int AS count FROM public.ester_guide_message
        WHERE user_id = $1 AND sender = 'ester' AND read_at IS NULL`,
      [userId],
    );
    return { unreadCount: Number(row?.count || 0) };
  }

  /** Insert a proactive Ester message exactly once. The unique dedupe key makes cron retries safe. */
  async sendProactive(input: EsterProactiveMessage) {
    const title = String(input.title || '').trim();
    const content = String(input.content || '').trim();
    const dedupeKey = String(input.dedupeKey || '').trim();
    if (!Number.isInteger(input.userId) || input.userId <= 0) throw new BadRequestException('INVALID_USER');
    if (!title || title.length > 120 || !content || content.length > 1200) throw new BadRequestException('INVALID_ESTER_MESSAGE');
    if (!dedupeKey || dedupeKey.length > 180) throw new BadRequestException('INVALID_DEDUPE_KEY');
    const actionPage = input.actionPage ? String(input.actionPage) : null;
    const actionParam = input.actionParam ? String(input.actionParam) : null;
    const actionUrl = input.actionUrl ? String(input.actionUrl).trim() : null;
    if (actionPage && !INTERNAL_ACTION_PAGES.has(actionPage)) throw new BadRequestException('UNAPPROVED_ESTER_ACTION_PAGE');
    if (actionParam && (!actionPage || !/^[A-Za-z0-9_-]{1,120}$/.test(actionParam))) throw new BadRequestException('INVALID_ESTER_ACTION_PARAM');
    if (actionUrl && !/^https:\/\/[^\s]+$/i.test(actionUrl)) throw new BadRequestException('INVALID_ESTER_ACTION_URL');
    if (actionPage && actionUrl) throw new BadRequestException('CHOOSE_ONE_ACTION_DESTINATION');

    await this.ensureThread(input.userId);
    const rows = await this.db.query(
      `INSERT INTO public.ester_guide_message
        (user_id, sender, content, answered, feature_keys, message_kind, title,
         action_label, action_page, action_param, action_url, dedupe_key, source_type, source_id)
       VALUES ($1, 'ester', $2, true, '[]'::jsonb, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (dedupe_key) DO NOTHING
       RETURNING id, user_id AS "userId", message_kind AS "kind", title, content,
                 action_label AS "actionLabel", action_page AS "actionPage",
                 action_param AS "actionParam", action_url AS "actionUrl",
                 created_at AS "createdAt"`,
      [input.userId, content, input.kind, title, input.actionLabel || null, actionPage, actionParam,
       actionUrl, dedupeKey, input.sourceType, input.sourceId ?? null],
    );
    return rows[0] || null;
  }

  /** Deliver a recommendation only when the caller has a real target and a destination for the action button. */
  async sendRecommendation(input: Omit<EsterProactiveMessage, 'kind' | 'sourceType'> & { sourceType?: string }) {
    if (!input.actionPage && !input.actionUrl) throw new BadRequestException('RECOMMENDATION_REQUIRES_ACTION_LINK');
    return this.sendProactive({
      ...input,
      kind: 'recommendation',
      sourceType: input.sourceType || 'ester_recommendation',
    });
  }

  /** Approved knowledge-base answers are also persisted in the same Ester conversation. */
  async ask(userId: number, question: unknown): Promise<GuideAnswer> {
    const q = typeof question === 'string' ? question.trim() : '';
    if (q.length < 2) throw new BadRequestException('QUESTION_TOO_SHORT');
    if (q.length > MAX_QUESTION) throw new BadRequestException('QUESTION_TOO_LONG');
    await this.ensureThread(userId);
    const discoveryAnswer = await this.discovery.discover(q).catch(() => null);
    let answer = discoveryAnswer ?? answerFromKnowledge(q);

    // Discovery requests keep their real-listing result (including honest empty results).
    // For support questions the model only classifies wording into a reviewed lesson;
    // it never generates the customer-facing answer.
    let intentKey: string | null = null;
    let classifierFailed = false;
    if (!discoveryAnswer && !answer.answered) {
      intentKey = await this.intent.classify(q, userId).catch(() => {
        classifierFailed = true;
        return null;
      });
      if (intentKey) answer = answerFromKnowledgeIntent(q, intentKey) ?? answer;
    }
    // Why an answer was not found, so unanswered questions can be reviewed (stored in metadata; no schema change).
    const unanswered = answer.answered ? {} : {
      unanswered: {
        language: detectLanguage(q),
        reason: discoveryAnswer ? 'discovery_no_match' : classifierFailed ? 'classifier_unavailable' : 'no_lesson_match',
        intentKey,
      },
    };
    await this.db.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO public.ester_guide_message (user_id, sender, content, answered, feature_keys)
         VALUES ($1, 'user', $2, NULL, '[]'::jsonb)`,
        [userId, q],
      );
      await manager.query(
        `INSERT INTO public.ester_guide_message
          (user_id, sender, content, answered, feature_keys, action_label, action_page, metadata)
         VALUES ($1, 'ester', $2, $3, $4::jsonb, $5, $6, $7::jsonb)`,
        [userId, answer.text, answer.answered, JSON.stringify(answer.featureKeys),
          answer.actionLabel || null, answer.actionPage || null,
          JSON.stringify({
            ...(answer.recommendations?.length ? { recommendations: answer.recommendations } : {}),
            ...(discoveryAnswer && !answer.answered ? { discovery: { attempted: true, noMatches: true } } : {}),
            ...unanswered,
          })],
      );
    });
    return answer;
  }

  async setReminders(userId: number, enabled: boolean) {
    await this.ensureThread(userId);
    await this.db.query(
      `UPDATE public.ester_guide_thread SET reminders_enabled = $2, updated_at = now() WHERE user_id = $1`,
      [userId, enabled],
    );
    return { remindersEnabled: enabled };
  }
}
