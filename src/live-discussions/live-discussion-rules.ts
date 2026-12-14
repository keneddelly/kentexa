/**
 * Pure rules for Live Discussions (no database). Lifecycle is set by people only; nothing here
 * fetches schedules or scores from outside.
 */
export const LIVE_STATUSES = ['upcoming', 'active', 'ended', 'archived'] as const;
export type LiveStatus = (typeof LIVE_STATUSES)[number];

const NEXT: Record<LiveStatus, LiveStatus[]> = {
  upcoming: ['active', 'archived'],
  active: ['ended', 'archived'],
  ended: ['archived'],
  archived: [],
};

export function canMoveStatus(from: LiveStatus, to: LiveStatus): boolean {
  return NEXT[from].includes(to);
}

export function isLiveStatus(value: unknown): value is LiveStatus {
  return typeof value === 'string' && (LIVE_STATUSES as readonly string[]).includes(value);
}

export const LIVE_TITLE_MAX = 160;
export const LIVE_DESCRIPTION_MAX = 2000;

export function cleanLiveTitle(raw: unknown): string {
  const title = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (title.length < 3) throw new Error('TITLE_TOO_SHORT');
  if (title.length > LIVE_TITLE_MAX) throw new Error('TITLE_TOO_LONG');
  return title;
}

export function cleanLiveDescription(raw: unknown): string | null {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (text.length > LIVE_DESCRIPTION_MAX) throw new Error('DESCRIPTION_TOO_LONG');
  return text;
}

/** Event times are optional, but when both are given the end must follow the start. */
export function validEventTimes(startsAt: Date | null, endsAt: Date | null): boolean {
  if (startsAt && endsAt) return endsAt.getTime() > startsAt.getTime();
  return true;
}

/** Owner decision 2026-12-14: a verified creator may go live with this many followers, or when an admin approves them. */
export const LIVE_CREATOR_MIN_FOLLOWERS = 500;

export function canGoLive(input: { verified: boolean; followers: number; approved: boolean }): boolean {
  if (!input.verified) return false;
  return input.approved || input.followers >= LIVE_CREATOR_MIN_FOLLOWERS;
}
