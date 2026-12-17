import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { answerFromKnowledge, GuideAnswer } from './guide-answer';

const MAX_QUESTION = 500;

@Injectable()
export class GuideService {
  constructor(private readonly db: DataSource) {}

  private async ensureThread(userId: number): Promise<void> {
    await this.db.query(
      `INSERT INTO public.ester_guide_thread (user_id)
       VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
  }

  /** Load the signed-in user's persistent, private Ester thread. */
  async getThread(userId: number) {
    await this.ensureThread(userId);
    const [thread] = await this.db.query(
      `SELECT reminders_enabled FROM public.ester_guide_thread WHERE user_id = $1`,
      [userId],
    );
    const messages = await this.db.query(
      `SELECT id, sender, content, answered, created_at AS "createdAt"
         FROM public.ester_guide_message
        WHERE user_id = $1
        ORDER BY id ASC
        LIMIT 200`,
      [userId],
    );
    return { remindersEnabled: thread?.reminders_enabled !== false, messages };
  }

  /** Persist both sides of every exchange; answers remain limited to approved claims. */
  async ask(userId: number, question: unknown): Promise<GuideAnswer> {
    const q = typeof question === 'string' ? question.trim() : '';
    if (q.length < 2) throw new BadRequestException('QUESTION_TOO_SHORT');
    if (q.length > MAX_QUESTION) throw new BadRequestException('QUESTION_TOO_LONG');
    await this.ensureThread(userId);
    const answer = answerFromKnowledge(q);
    await this.db.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO public.ester_guide_message (user_id, sender, content, answered, feature_keys)
         VALUES ($1, 'user', $2, NULL, '[]'::jsonb)`,
        [userId, q],
      );
      await manager.query(
        `INSERT INTO public.ester_guide_message (user_id, sender, content, answered, feature_keys)
         VALUES ($1, 'ester', $2, $3, $4::jsonb)`,
        [userId, answer.text, answer.answered, JSON.stringify(answer.featureKeys)],
      );
    });
    return answer;
  }

  /** Opt out of proactive account-completion reminders without disabling chat. */
  async setReminders(userId: number, enabled: boolean) {
    await this.ensureThread(userId);
    await this.db.query(
      `UPDATE public.ester_guide_thread
          SET reminders_enabled = $2, updated_at = now()
        WHERE user_id = $1`,
      [userId, enabled],
    );
    return { remindersEnabled: enabled };
  }
}
