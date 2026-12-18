import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { MailService } from '../mail/mail.service';
import { BACKEND_URL, FRONTEND_URL } from '../config/urls.config';
import { PUBLIC_TO_GUESTS } from '../commerce-profiles/public-visibility';
import { seriesEmailToken } from './series-email-token';

const BATCH_SIZE = 30;
const MAX_ATTEMPTS = 5;

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  } as Record<string, string>)[c]);

@Injectable()
export class SeriesEmailNotificationService {
  private readonly logger = new Logger(SeriesEmailNotificationService.name);
  private running = false;

  constructor(private readonly db: DataSource, private readonly mail: MailService) {}

  private configured(): boolean {
    return process.env.SERIES_EMAIL_NOTIFICATIONS_ENABLED !== 'false'
      && Boolean(process.env.MAIL_USER && process.env.MAIL_PASS && process.env.JWT_SECRET);
  }

  @Cron('*/5 * * * *', { name: 'series-email-notifications' })
  async dispatchPending(): Promise<{ sent: number; failed: number; skipped: number }> {
    const result = { sent: 0, failed: 0, skipped: 0 };
    if (!this.configured() || this.running) return result;
    this.running = true;
    try {
      await this.db.query(
        `UPDATE public.content_series_email_delivery
            SET status = 'failed', "claimedAt" = NULL,
                "lastError" = COALESCE("lastError", 'Delivery worker stopped before completion')
          WHERE status = 'sending' AND attempts >= $1
            AND "claimedAt" < now() - interval '15 minutes'`,
        [MAX_ATTEMPTS],
      );
      const claimed: Array<{ id: string; subscriptionId: number; postId: number; attempts: number }> =
        await this.db.transaction(async (manager) => manager.query(
          \`WITH picked AS (
             SELECT id FROM public.content_series_email_delivery
              WHERE attempts < $1
                AND (status = 'pending' OR (status = 'sending' AND "claimedAt" < now() - interval '15 minutes'))
              ORDER BY "createdAt", id
              LIMIT $2
              FOR UPDATE SKIP LOCKED
           )
           UPDATE public.content_series_email_delivery d
              SET status = 'sending', "claimedAt" = now(), attempts = d.attempts + 1
             FROM picked
            WHERE d.id = picked.id
           RETURNING d.id::text, d."subscriptionId", d."postId", d.attempts\`,
          [MAX_ATTEMPTS, BATCH_SIZE],
        ));

      for (const job of claimed) {
        try {
          const [row] = await this.db.query(
            \`SELECT sub.email, sub.id AS "subscriptionId", s.id AS "seriesId", s.title AS "seriesTitle",
                    e.title AS "episodeTitle", x.title AS "postTitle"
               FROM public.content_series_email_subscription sub
               JOIN public.content_series s ON s.id = sub."seriesId"
               JOIN public.content_series_episode e ON e."seriesId" = s.id AND e."postId" = $2::int
               JOIN public.business_feed_item x ON x.id = e."postId"
              WHERE sub.id = $1::int AND sub.status = 'active' AND s.status = 'published'
                AND \` + PUBLIC_TO_GUESTS('x'),
            [job.subscriptionId, job.postId],
          );
          if (!row) {
            await this.db.query(
              \`UPDATE public.content_series_email_delivery SET status = 'failed', "lastError" = 'Subscription or episode is no longer eligible', "claimedAt" = NULL WHERE id = $1::bigint\`,
              [job.id],
            );
            result.skipped += 1;
            continue;
          }
          const token = seriesEmailToken(Number(row.subscriptionId), Number(row.seriesId), process.env.JWT_SECRET || '');
          const unsubscribeUrl = BACKEND_URL + '/series/email-subscriptions/unsubscribe?token=' + encodeURIComponent(token);
          const seriesUrl = FRONTEND_URL + '/series/' + Number(row.seriesId);
          const episodeUrl = FRONTEND_URL + '/post/' + Number(job.postId);
          const title = String(row.episodeTitle || row.postTitle || 'Sehemu mpya').slice(0, 160);
          const seriesTitle = String(row.seriesTitle || 'Mfululizo').slice(0, 160);
          const html = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f1419">'
            + '<div style="font-size:24px;font-weight:800;color:#0f1419">Kente<span style="color:#2563eb">Xa</span></div>'
            + '<h2 style="font-size:21px;margin:22px 0 8px">Sehemu mpya imeongezwa</h2>'
            + '<p style="color:#536471;line-height:1.6">Mfululizo <strong>' + escapeHtml(seriesTitle)
            + '</strong> una sehemu mpya: <strong>' + escapeHtml(title) + '</strong>.</p>'
            + '<p style="margin:22px 0"><a href="' + escapeHtml(episodeUrl)
            + '" style="display:inline-block;padding:12px 20px;border-radius:24px;background:#1d4ed8;color:#fff;text-decoration:none;font-weight:700">Soma sehemu mpya</a></p>'
            + '<p><a href="' + escapeHtml(seriesUrl) + '" style="color:#1d4ed8">Angalia mfululizo</a></p>'
            + '<hr style="border:0;border-top:1px solid #e5e7eb;margin:24px 0">'
            + '<p style="font-size:12px;color:#64748b;line-height:1.6">Umepokea barua hii kwa sababu uliomba taarifa za mfululizo huu. '
            + '<a href="' + escapeHtml(unsubscribeUrl) + '" style="color:#64748b">Jiondoe kwenye taarifa za mfululizo huu</a>.</p></div>';
          const ok = await this.mail.sendPostDigest(
            String(row.email),
            'KenteXa — Sehemu mpya: ' + seriesTitle,
            html,
            unsubscribeUrl,
          );
          if (!ok) throw new Error('SMTP delivery failed');
          await this.db.query(
            \`UPDATE public.content_series_email_delivery SET status = 'sent', "sentAt" = now(), "claimedAt" = NULL, "lastError" = NULL WHERE id = $1::bigint\`,
            [job.id],
          );
          result.sent += 1;
        } catch (error: any) {
          const message = String(error?.message || error).slice(0, 500);
          await this.db.query(
            \`UPDATE public.content_series_email_delivery
                SET status = CASE WHEN attempts >= $2 THEN 'failed' ELSE 'pending' END,
                    "lastError" = $3, "claimedAt" = NULL
              WHERE id = $1::bigint\`,
            [job.id, MAX_ATTEMPTS, message],
          ).catch(() => undefined);
          this.logger.warn('Series email delivery job ' + job.id + ' failed: ' + message);
          result.failed += 1;
        }
      }
      return result;
    } finally {
      this.running = false;
    }
  }
}
