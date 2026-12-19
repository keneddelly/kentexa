/**
 * Social email digest — pure helpers (owner approved 2026-12-13).
 * Social events go into one daily email per person; order and payment events are not here
 * (they already send their own emails from NotificationsService).
 */
import { createHmac, timingSafeEqual } from 'crypto';

export const SOCIAL_DIGEST_TYPES = ['follow', 'follow_back', 'comment', 'comment_reply', 'save', 'review_received'];

export const isDigestType = (type: unknown): boolean => SOCIAL_DIGEST_TYPES.includes(String(type));

const escapeHtml = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);

export interface DigestRow { title: string; body: string; actionUrl: string | null; createdAt: Date | string }

export function digestSubjectFor(count: number): string {
  return count === 1 ? 'KenteXa — Kuna taarifa mpya kwenye akaunti yako' : `KenteXa — Taarifa ${count} mpya kwenye akaunti yako`;
}

export function digestHtml(rows: DigestRow[], siteUrl: string, unsubscribeUrl: string): string {
  const items = rows.map((r) => {
    const link = r.actionUrl ? `<a href="${escapeHtml(r.actionUrl)}" style="color:#1d4ed8;text-decoration:none;">Fungua</a>` : '';
    return `<li style="margin:0 0 14px;"><strong>${escapeHtml(r.title)}</strong><br><span style="color:#536471;">${escapeHtml(r.body)}</span> ${link}</li>`;
  }).join('');
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:16px;color:#0f1419;">
  <p>Habari, haya ni muhtasari wa taarifa zako za leo kwenye KenteXa:</p>
  <ul style="padding-left:18px;">${items}</ul>
  <p><a href="${escapeHtml(siteUrl)}" style="color:#1d4ed8;">Fungua KenteXa</a></p>
  <p style="font-size:12px;color:#8b98a5;">Hupokei muhtasari huu? <a href="${escapeHtml(unsubscribeUrl)}">Jiondoe</a>.</p>
</div>`;
}

const PURPOSE = 'email-digest-unsub:';

export function emailDigestToken(userId: number, secret: string): string {
  const sig = createHmac('sha256', secret).update(`${PURPOSE}${userId}`).digest('base64url');
  return `${userId}.${sig}`;
}

export function verifyEmailDigestToken(token: unknown, secret: string): number | null {
  const raw = String(token || '').slice(0, 200);
  const dot = raw.indexOf('.');
  if (dot < 1 || !secret) return null;
  const userId = Number(raw.slice(0, dot));
  if (!Number.isInteger(userId) || userId < 1) return null;
  const expected = emailDigestToken(userId, secret);
  const a = Buffer.from(expected);
  const b = Buffer.from(raw);
  return a.length === b.length && timingSafeEqual(a, b) ? userId : null;
}
