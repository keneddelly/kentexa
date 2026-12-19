/**
 * Follower post digest — pure helpers (no database, no mail).
 * Owner approved 2026-11-28: one daily email about new public posts from followed businesses.
 */
import { createHmac, timingSafeEqual } from 'crypto';

export const DIGEST_MAX_POSTS_PER_BUSINESS = 3;
export const DIGEST_MAX_BUSINESSES = 5;

export interface DigestPostRow {
  id: number;
  title: string;
  /** 'p<commerceProfileId>' for a business post, 'c<communityId>' for a community discussion. */
  groupKey: string;
  /** The business name, or the community's name for a discussion. */
  label: string;
  inCommunity: boolean;
}

export interface DigestSection {
  groupKey: string;
  label: string;
  inCommunity: boolean;
  count: number;
  posts: { id: number; title: string }[];
}

export function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Signed, one-purpose token for the unsubscribe link: "<userId>.<sig>". */
export function digestToken(userId: number, secret: string): string {
  const sig = createHmac('sha256', secret).update(`digest-unsub:${userId}`).digest('base64url');
  return `${userId}.${sig}`;
}

/** Returns the user id if the token is genuine, otherwise null. Constant-time compare. */
export function verifyDigestToken(token: unknown, secret: string): number | null {
  const raw = String(token || '').slice(0, 200);
  const dot = raw.indexOf('.');
  if (dot < 1) return null;
  const userId = Number(raw.slice(0, dot));
  if (!Number.isInteger(userId) || userId <= 0) return null;
  const expected = Buffer.from(digestToken(userId, secret));
  const given = Buffer.from(raw);
  if (expected.length !== given.length) return null;
  return timingSafeEqual(expected, given) ? userId : null;
}

/** Group new posts by business or community: newest first, a few titles each, a few groups per email. */
export function groupDigest(rows: DigestPostRow[]): DigestSection[] {
  const byBiz = new Map<string, DigestSection>();
  for (const r of rows) {
    let s = byBiz.get(r.groupKey);
    if (!s) {
      s = { groupKey: r.groupKey, label: r.label || 'Biashara', inCommunity: !!r.inCommunity, count: 0, posts: [] };
      byBiz.set(r.groupKey, s);
    }
    s.count += 1;
    if (s.posts.length < DIGEST_MAX_POSTS_PER_BUSINESS) s.posts.push({ id: r.id, title: r.title || '' });
  }
  return [...byBiz.values()].slice(0, DIGEST_MAX_BUSINESSES);
}

export function digestSubject(sections: DigestSection[]): string {
  const posts = sections.reduce((n, s) => n + s.count, 0);
  return posts === 1
    ? 'KenteXa — Biashara uliyoifuata imechapisha kitu kipya'
    : `KenteXa — Biashara ulizozifuata zimechapisha machapisho ${posts} mapya`;
}
