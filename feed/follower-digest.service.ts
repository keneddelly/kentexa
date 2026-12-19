/**
 * Follower post digest (owner approved 2026-11-28): once a day, a person who turned it on gets
 * ONE email listing new public posts from the businesses they follow. Off unless
 * FOLLOWER_DIGEST_ENABLED=true. Each person opts in with emailPostUpdates.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { MailService } from '../mail/mail.service';
import { BACKEND_URL, FRONTEND_URL } from '../config/urls.config';
import {
  DigestPostRow,
  DigestSection,
  digestSubject,
  digestToken,
  escapeHtml,
  groupDigest,
  verifyDigestToken,
} from './follower-digest';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_USERS_PER_RUN = 2000;

interface DigestUser {
  id: number;
  email: string;
  name: string | null;
  lastPostDigestAt: Date | null;
}

@Injectable()
export class FollowerDigestService {
  private readonly logger = new Logger(FollowerDigestService.name);
  private running = false;

  constructor(
    private readonly db: DataSource,
    private readonly mail: MailService,
  ) {}

  // Retired 2026-12-13 (owner approved): followed-business posts now go into the one daily social
  // email digest (src/notifications/email-digest.service.ts). This job no longer sends.
  private enabled(): boolean {
    return false;
  }

  private secret(): string {
    return process.env.JWT_SECRET || '';
  }

  /** 18:00 in Dar es Salaam, once a day. */
  @Cron('0 18 * * *', { name: 'follower-post-digest', timeZone: 'Africa/Dar_es_Salaam' })
  async runDaily(): Promise<void> {
    await this.runOnce();
  }

  async runOnce(now: Date = new Date()): Promise<{ sent: number; skipped: number; failed: number }> {
    const result = { sent: 0, skipped: 0, failed: 0 };
    if (!this.enabled() || this.running) return result;
    if (!this.secret()) {
      this.logger.warn('Follower digest not run: JWT_SECRET is not set (needed for unsubscribe links)');
      return result;
    }
    this.running = true;
    try {
      let users: DigestUser[];
      try {
        users = await this.db.query(
          `SELECT id, email, name, "lastPostDigestAt" FROM public."user"
          WHERE "emailPostUpdates" = true AND "isVerified" = true AND "marketingOptOut" = false
            AND email IS NOT NULL AND email <> ''
          ORDER BY id LIMIT ${MAX_USERS_PER_RUN}`,
        );
      } catch (err) {
        // Most likely the digest migration has not run yet. Nothing is sent; nothing else breaks.
        this.logger.warn(`Follower digest skipped: ${(err as Error).message}`);
        return result;
      }
      for (const u of users) {
        try {
          result[await this.digestFor(u, now)] += 1;
        } catch (err) {
          result.failed += 1;
          this.logger.warn(`Follower digest failed for user ${u.id}: ${(err as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
    this.logger.log(`Follower digest finished: ${JSON.stringify(result)}`);
    return result;
  }

  private async digestFor(u: DigestUser, now: Date): Promise<'sent' | 'skipped' | 'failed'> {
    const since = u.lastPostDigestAt ? new Date(u.lastPostDigestAt) : new Date(now.getTime() - DAY_MS);
    // Two sources, both public posts only (email is never followers-only or request-only content):
    //  1. a business post in a profile this person follows, outside communities;
    //  2. any new discussion in an active community this person has joined (request-only too).
    //     Communities the person has not joined never send email, even if a followed business posts there.
    // Hidden or inactive profiles, auto-listings and the person's own posts are always left out.
    const rows: DigestPostRow[] = await this.db.query(
      `SELECT x.id, x.title,
              CASE WHEN x."communityId" IS NULL THEN 'p' || x."commerceProfileId" ELSE 'c' || x."communityId" END AS "groupKey",
              CASE WHEN x."communityId" IS NULL
                   THEN COALESCE(NULLIF(cp."displayName", ''), NULLIF(bu."storeName", ''), bu.name, 'Biashara')
                   ELSE cv.name END AS label,
              (x."communityId" IS NOT NULL) AS "inCommunity"
         FROM public.business_feed_item x
         LEFT JOIN public.commerce_profile cp ON cp.id = x."commerceProfileId"
         LEFT JOIN public."user" bu ON bu.id = x."businessId"
         LEFT JOIN public.community cv ON cv.id = x."communityId"
        WHERE x."isActive" = true AND x.status::text = 'published' AND x.visibility::text = 'public'
          AND x."autoListing" = false AND x."businessId" <> $1
          AND x."createdAt" > $2 AND x."createdAt" <= $3
          AND (x."commerceProfileId" IS NULL OR (cp.status::text = 'active' AND cp."hiddenFromPublic" = false))
          AND (
            (x."communityId" IS NULL AND EXISTS (
               SELECT 1 FROM public.commerce_profile_follow f
                WHERE f."followerId" = $1 AND f."commerceProfileId" = x."commerceProfileId"))
            OR (x."communityId" IS NOT NULL AND cv.status = 'active' AND EXISTS (
               SELECT 1 FROM public.community_member m
                WHERE m."communityId" = cv.id AND m."userId" = $1 AND m.status = 'active'))
          )
        ORDER BY x."createdAt" DESC
        LIMIT 60`,
      [u.id, since, now],
    );

    if (rows.length === 0) {
      await this.db.query(`UPDATE public."user" SET "lastPostDigestAt" = $2 WHERE id = $1`, [u.id, now]);
      return 'skipped';
    }

    const sections = groupDigest(rows);
    const unsubscribeUrl = this.unsubscribeUrl(u.id);
    const ok = await this.mail.sendPostDigest(
      u.email,
      digestSubject(sections),
      this.digestHtml(u.name, sections, unsubscribeUrl),
      unsubscribeUrl,
    );
    if (!ok) return 'failed';
    await this.db.query(`UPDATE public."user" SET "lastPostDigestAt" = $2 WHERE id = $1`, [u.id, now]);
    return 'sent';
  }

  unsubscribeUrl(userId: number): string {
    return `${BACKEND_URL.replace(/\/$/, '')}/email/digest/unsubscribe?t=${encodeURIComponent(digestToken(userId, this.secret()))}`;
  }

  /** Turns the digest off for the person the token belongs to. Returns false for a bad token. */
  async unsubscribe(token: unknown): Promise<boolean> {
    const userId = verifyDigestToken(token, this.secret());
    if (!userId) return false;
    await this.db.query(`UPDATE public."user" SET "emailPostUpdates" = false WHERE id = $1`, [userId]);
    return true;
  }

  async getPreference(userId: number): Promise<{ enabled: boolean }> {
    const [row] = await this.db.query(`SELECT "emailPostUpdates" FROM public."user" WHERE id = $1`, [userId]);
    return { enabled: !!row?.emailPostUpdates };
  }

  async setPreference(userId: number, enabled: boolean): Promise<{ enabled: boolean }> {
    await this.db.query(`UPDATE public."user" SET "emailPostUpdates" = $2 WHERE id = $1`, [userId, enabled]);
    return { enabled };
  }

  digestHtml(name: string | null, sections: DigestSection[], unsubscribeUrl: string): string {
    const blocks = sections
      .map((s) => {
        const count = s.inCommunity
          ? (s.count === 1 ? '1 mjadala mpya' : `${s.count} mijadala mipya`)
          : (s.count === 1 ? '1 chapisho jipya' : `${s.count} machapisho mapya`);
        const titles = s.posts
          .map(
            (p) =>
              `<div style="margin:6px 0;"><a href="${FRONTEND_URL}/post/${Number(p.id)}?src=email" style="color:#1d4ed8;text-decoration:none;font-size:14px;">${escapeHtml(String(p.title).slice(0, 140))}</a></div>`,
          )
          .join('');
        return `<div style="padding:14px 0;border-top:1px solid #e6ecf0;">
            <div style="font-weight:700;color:#0f1419;font-size:15px;">${escapeHtml(s.label)}</div>
            <div style="color:#536471;font-size:13px;margin:2px 0 4px;">${count}</div>
            ${titles}
          </div>`;
      })
      .join('');
    return `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#0f1419;">
        <div style="font-size:22px;font-weight:900;">Kente<span style="color:#1d4ed8;">Xa</span></div>
        <p style="font-size:15px;line-height:1.6;">Habari ${escapeHtml(name || '')},</p>
        <p style="font-size:15px;line-height:1.6;">Biashara na jumuiya zako kwenye KenteXa zimechapisha mambo mapya:</p>
        ${blocks}
        <p style="margin-top:18px;"><a href="${FRONTEND_URL}?src=email" style="color:#1d4ed8;">Fungua KenteXa</a></p>
        <p style="color:#94a3b8;font-size:12px;line-height:1.6;margin-top:24px;">
          Unapokea barua hii kwa sababu uliomba taarifa za machapisho. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#64748b;">Acha kupokea barua hizi</a>
        </p>
      </div>`;
  }
}
