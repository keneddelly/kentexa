/**
 * Kentexa Growth Representative — phase 1 rules (issue #510, plan approved 2026-12-10).
 * Pure functions only: scoring, content hashing, and the approval gate that every outbound action passes.
 * The system sends nothing in phase 1; a person sends each approved message by hand.
 */
import { createHash } from 'crypto';

export const GROWTH_PLATFORMS = ['instagram', 'facebook', 'tiktok', 'google', 'linkedin', 'whatsapp', 'website', 'other'] as const;
export const GROWTH_ACTIONS = ['comment', 'direct_message', 'email', 'proposal'] as const;
export const GROWTH_LANGUAGES = ['sw', 'en'] as const;
export const LEAD_STATUSES = ['discovered', 'researched', 'qualified', 'draft_ready', 'pending_approval', 'contacted', 'responded', 'interested', 'negotiating', 'registered', 'active', 'rejected', 'not_a_fit', 'do_not_contact', 'follow_up_due', 'closed_lost'] as const;

/** Approval expires after 7 days (owner decision, 2026-12-10). */
export const APPROVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Scoring weights from the brief; the owner may tune them. Max points per dimension. */
export const SCORE_DIMENSIONS: Record<string, number> = {
  active_business: 20,
  product_fit: 20,
  online_presence: 15,
  discovery_opportunity: 15,
  seller_potential: 15,
  contact_channel: 10,
  partnership_potential: 5,
};

export type ScoreInput = Record<string, { points: number; evidence?: string | null }>;

export type ScoreResult = {
  total: number;
  band: 'high' | 'worth_approaching' | 'research_further' | 'low';
  breakdown: Record<string, { points: number; max: number; evidence: string }>;
};

/** Each point needs evidence. Unknown dimensions are refused; missing dimensions score zero. */
export function scoreLead(input: ScoreInput): ScoreResult {
  const breakdown: ScoreResult['breakdown'] = {};
  let total = 0;
  for (const key of Object.keys(input || {})) {
    if (!(key in SCORE_DIMENSIONS)) throw new Error(`unknown score dimension: ${key}`);
  }
  for (const [key, max] of Object.entries(SCORE_DIMENSIONS)) {
    const raw = input?.[key];
    const points = Math.max(0, Math.min(max, Math.round(Number(raw?.points ?? 0)) || 0));
    const evidence = String(raw?.evidence ?? '').trim().slice(0, 500);
    if (points > 0 && !evidence) throw new Error(`evidence required for ${key}`);
    breakdown[key] = { points, max, evidence };
    total += points;
  }
  const band = total >= 80 ? 'high' : total >= 60 ? 'worth_approaching' : total >= 40 ? 'research_further' : 'low';
  return { total, band, breakdown };
}

/** Hash of exactly what a person would send. Any change to the words changes the hash. */
export function contentHash(p: { recipient: string; platform: string; action: string; body: string }): string {
  const canonical = JSON.stringify([
    String(p.recipient).trim(),
    String(p.platform).trim(),
    String(p.action).trim(),
    String(p.body).normalize('NFC').trim(),
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

export type ApprovalRow = {
  recipient: string;
  platform: string;
  action: string;
  contentHash: string;
  expiresAt: Date | string;
  revoked: boolean;
};

/**
 * The gate: a send is allowed only when a live approval matches the exact recipient, platform,
 * action and content hash, and has not expired. Returns the reason when refused.
 */
export function checkSendAllowed(
  approval: ApprovalRow | null,
  want: { recipient: string; platform: string; action: string; contentHash: string },
  now: Date = new Date(),
): { ok: true } | { ok: false; reason: 'no_approval' | 'revoked' | 'expired' | 'mismatch' } {
  if (!approval) return { ok: false, reason: 'no_approval' };
  if (approval.revoked) return { ok: false, reason: 'revoked' };
  if (new Date(approval.expiresAt).getTime() <= now.getTime()) return { ok: false, reason: 'expired' };
  const same =
    approval.recipient === want.recipient &&
    approval.platform === want.platform &&
    approval.action === want.action &&
    approval.contentHash === want.contentHash;
  return same ? { ok: true } : { ok: false, reason: 'mismatch' };
}

/** A recipient is the public page or handle the message goes to. Matching is exact, after trimming. */
export const normalizeRecipient = (s: string) => String(s || '').trim().replace(/\/+$/, '').toLowerCase();
