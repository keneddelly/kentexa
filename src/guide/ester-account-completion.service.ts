import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { NotificationType } from '../notifications/entities/notification.entity';
import { GuideService } from './guide.service';
import { shouldSendAccountReminder } from './ester-account-completion';

@Injectable()
export class EsterAccountCompletionService {
  private readonly logger = new Logger(EsterAccountCompletionService.name);

  constructor(
    private readonly db: DataSource,
    private readonly inApp: InAppNotificationService,
    private readonly guide: GuideService,
  ) {}

  /** Once a day, Dar es Salaam time: send a real Ester Inbox message for incomplete contact details. */
  @Cron('0 10 * * *', { name: 'ester-account-completion', timeZone: 'Africa/Dar_es_Salaam' })
  async sendReminders(now = new Date()): Promise<number> {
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
        `SELECT user_id, COUNT(*)::int AS sent, MAX(created_at) AS last
           FROM public.ester_guide_message
          WHERE source_type = 'ester_account_completion' AND user_id = ANY($1::int[])
          GROUP BY user_id`,
        [ids],
      );
      const byUser = new Map(history.map((h) => [Number(h.user_id), h]));
      let sent = 0;
      for (const c of candidates) {
        const h = byUser.get(Number(c.id));
        const count = h ? Number(h.sent) : 0;
        const ok = shouldSendAccountReminder({
          userId: Number(c.id), createdAt: new Date(c.createdAt),
          hasPhone: !!c.phone, hasVerifiedEmail: !!c.emailVerifiedAt,
          sentCount: count, lastSentAt: h?.last ? new Date(h.last) : null, now,
        });
        if (!ok) continue;
        const message = await this.guide.sendProactive({
          userId: Number(c.id), kind: 'account',
          title: 'Kamilisha taarifa za akaunti yako',
          content: 'Akaunti yako bado haina namba ya simu iliyowekwa. Ongeza namba yako ili kurahisisha usalama wa akaunti na upokee taarifa muhimu za Kentexa.',
          actionLabel: 'Ongeza namba ya simu',
          actionPage: 'CustomerProfile', actionParam: 'phone',
          dedupeKey: `ester-account-completion:${c.id}:${count + 1}`,
          sourceType: 'ester_account_completion',
        });
        if (!message) continue;
        await this.inApp.notify({
          userId: Number(c.id), type: NotificationType.SYSTEM,
          title: 'Ester · Kamilisha akaunti yako',
          body: 'Una ujumbe mpya kutoka Ester wenye hatua ya kukamilisha akaunti.',
          actionPage: 'KentexaGuide', actionParam: String(message.id),
          sourceType: 'ester_guide_message', sourceId: Number(message.id),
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
