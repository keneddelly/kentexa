import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { NotificationType } from '../notifications/entities/notification.entity';
import {
  ESTER_ACTION, ESTER_REMINDER, shouldSendAccountReminder,
} from './ester-account-completion';

@Injectable()
export class EsterAccountCompletionService {
  private readonly logger = new Logger(EsterAccountCompletionService.name);

  constructor(
    private readonly db: DataSource,
    private readonly inApp: InAppNotificationService,
  ) {}

  /** Once a day, Dar es Salaam time: remind new accounts with no phone and no verified email. */
  @Cron('0 10 * * *', { name: 'ester-account-completion', timeZone: 'Africa/Dar_es_Salaam' })
  async sendReminders(now = new Date()): Promise<number> {
    // Safe by default: no proactive user messages until the owner explicitly enables the pilot.
    if (process.env.ESTER_REMINDERS_ENABLED !== 'true') return 0;
    try {
      const candidates: Array<{ id: number; createdAt: Date; phone: string | null; emailVerifiedAt: Date | null }> =
        await this.db.query(
          `SELECT u.id, u."createdAt", u.phone, u."emailVerifiedAt"
             FROM public."user" u
            WHERE u."createdAt" >= now() - interval '14 days'
              AND (u.phone IS NULL OR u.phone = '')
              AND u."emailVerifiedAt" IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM public.ester_guide_thread et
                 WHERE et.user_id = u.id AND et.reminders_enabled = false
              )`,
        );
      if (!candidates.length) return 0;
      const ids = candidates.map((c) => c.id);
      const history: Array<{ user_id: number; sent: number; last: Date | null }> = await this.db.query(
        `SELECT user_id, COUNT(*)::int AS sent, MAX("createdAt") AS last
           FROM public.notification
          WHERE "actionParam" = $1 AND user_id = ANY($2::int[])
          GROUP BY user_id`,
        [ESTER_ACTION, ids],
      );
      const byUser = new Map(history.map((h) => [Number(h.user_id), h]));
      let sent = 0;
      for (const c of candidates) {
        const h = byUser.get(Number(c.id));
        const ok = shouldSendAccountReminder({
          userId: Number(c.id),
          createdAt: new Date(c.createdAt),
          hasPhone: !!c.phone,
          hasVerifiedEmail: !!c.emailVerifiedAt,
          sentCount: h ? Number(h.sent) : 0,
          lastSentAt: h?.last ? new Date(h.last) : null,
          now,
        });
        if (!ok) continue;
        await this.inApp.notify({
          userId: Number(c.id),
          type: NotificationType.SYSTEM,
          title: ESTER_REMINDER.title,
          body: ESTER_REMINDER.body,
          icon: '✨',
          actionPage: ESTER_REMINDER.actionPage,
          actionParam: ESTER_ACTION,
          sourceType: ESTER_ACTION,
          classificationStatus: 'resolved',
        });
        sent += 1;
      }
      return sent;
    } catch (err) {
      this.logger.warn(`ester-account-completion failed: ${(err as Error)?.message || err}`);
      return 0;
    }
  }
}
