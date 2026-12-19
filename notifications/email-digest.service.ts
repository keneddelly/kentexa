/**
 * Daily social email digest (owner approved 2026-12-13). Off unless EMAIL_DIGEST_ENABLED=true.
 * One email per person per day at 19:00 Dar es Salaam, listing their queued social events.
 * Only verified addresses that have not unsubscribed get email.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { MailService } from '../mail/mail.service';
import { BACKEND_URL, FRONTEND_URL } from '../config/urls.config';
import { DigestRow, digestHtml, digestSubjectFor, emailDigestToken } from './email-digest';

const MAX_USERS_PER_RUN = 2000;
const MAX_ROWS_PER_EMAIL = 50;

@Injectable()
export class EmailDigestService {
  private readonly logger = new Logger(EmailDigestService.name);
  private running = false;

  constructor(private readonly db: DataSource, private readonly mail: MailService) {}

  private enabled(): boolean {
    return process.env.EMAIL_DIGEST_ENABLED === 'true';
  }

  @Cron('0 19 * * *', { name: 'social-email-digest', timeZone: 'Africa/Dar_es_Salaam' })
  async runDaily(): Promise<void> {
    await this.runOnce();
  }

  /** Instant emails (new messages): every 5 minutes, one email per person per run. */
  @Cron('*/5 * * * *', { name: 'instant-email' })
  async runInstant(): Promise<void> {
    await this.sendQueued(true);
  }

  async runOnce(): Promise<{ sent: number; skipped: number; failed: number }> {
    return this.sendQueued(false);
  }

  private async sendQueued(instant: boolean): Promise<{ sent: number; skipped: number; failed: number }> {
    const result = { sent: 0, skipped: 0, failed: 0 };
    if (!this.enabled() || this.running) return result;
    const secret = process.env.JWT_SECRET || '';
    if (!secret) {
      this.logger.warn('Social email digest not run: JWT_SECRET is not set (needed for unsubscribe links)');
      return result;
    }
    this.running = true;
    try {
      const users: Array<{ id: number; email: string }> = await this.db.query(
        `SELECT DISTINCT u.id, u.email
           FROM public.notification_email_queue q
           JOIN public."user" u ON u.id = q."userId"
          WHERE q."sentAt" IS NULL AND q.instant = $2
            AND u.email IS NOT NULL AND u."emailVerifiedAt" IS NOT NULL AND u."emailDigestOff" = false
          LIMIT $1`,
        [MAX_USERS_PER_RUN, instant],
      );
      for (const u of users) {
        try {
          const rows: Array<DigestRow & { id: number }> = await this.db.query(
            `SELECT id, title, body, "actionUrl", "createdAt" FROM public.notification_email_queue
              WHERE "userId" = $1 AND "sentAt" IS NULL AND instant = $3 ORDER BY "createdAt" ASC LIMIT $2`,
            [u.id, MAX_ROWS_PER_EMAIL, instant],
          );
          if (!rows.length) { result.skipped += 1; continue; }
          // One post can reach a person through a followed business and a community: show it once.
          const seen = new Set<string>();
          const unique = rows.filter((r) => {
            const key = `${r.actionUrl || ''}|${r.title}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          const unsubscribeUrl = `${BACKEND_URL}/notifications/email-digest/unsubscribe?token=${encodeURIComponent(emailDigestToken(u.id, secret))}`;
          const ok = await this.mail.sendPostDigest(
            u.email,
            digestSubjectFor(unique.length),
            digestHtml(unique, FRONTEND_URL, unsubscribeUrl),
            unsubscribeUrl,
          );
          if (!ok) { result.failed += 1; continue; }
          await this.db.query(
            `UPDATE public.notification_email_queue SET "sentAt" = now() WHERE id = ANY($1::int[])`,
            [rows.map((r) => r.id)],
          );
          result.sent += 1;
        } catch (err: any) {
          result.failed += 1;
          this.logger.warn(`Social digest failed for user ${u.id}: ${err?.message || err}`);
        }
      }
      return result;
    } finally {
      this.running = false;
    }
  }
}
