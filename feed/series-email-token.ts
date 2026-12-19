import { createHmac, timingSafeEqual } from 'crypto';

const PURPOSE = 'series-email-unsubscribe:';

export function seriesEmailToken(subscriptionId: number, seriesId: number, secret: string): string {
  const payload = `${subscriptionId}.${seriesId}`;
  const signature = createHmac('sha256', secret).update(`${PURPOSE}${payload}`).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifySeriesEmailToken(raw: unknown, secret: string): { subscriptionId: number; seriesId: number } | null {
  const token = String(raw || '').slice(0, 256);
  if (!secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const subscriptionId = Number(parts[0]);
  const seriesId = Number(parts[1]);
  if (!Number.isSafeInteger(subscriptionId) || subscriptionId < 1 || !Number.isSafeInteger(seriesId) || seriesId < 1) return null;
  const expected = seriesEmailToken(subscriptionId, seriesId, secret);
  const a = Buffer.from(expected);
  const b = Buffer.from(token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { subscriptionId, seriesId };
}
