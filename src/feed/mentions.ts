/**
 * @mentions in a Moment (owner approved 2026-12-14): any public thing can be mentioned, the way
 * Instagram does it. The composer sends where each mention sits in the text; the server checks
 * every one again and stores it as a reference. Offsets are UTF-16 code units (String.slice).
 */
export const MENTION_KINDS = ['profile', 'product', 'service', 'listing', 'series', 'post', 'community'] as const;
export type MentionKind = (typeof MENTION_KINDS)[number];

/** A post can mention at most this many things; more are ignored. */
export const MAX_MENTIONS = 10;

export type MentionInput = {
  kind: MentionKind;
  entityId: number;
  startOffset: number;
  endOffset: number;
  matchedText: string;
};

/** Keeps only well-formed mentions, at most MAX_MENTIONS. Anything else is dropped silently. */
export function cleanMentionInputs(raw: unknown): MentionInput[] {
  if (!Array.isArray(raw)) return [];
  const out: MentionInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { kind, entityId, startOffset, endOffset, matchedText } = item as Record<string, unknown>;
    const id = Number(entityId);
    const start = Number(startOffset);
    const end = Number(endOffset);
    if (!(MENTION_KINDS as readonly unknown[]).includes(kind)) continue;
    if (!Number.isInteger(id) || id <= 0) continue;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) continue;
    if (typeof matchedText !== 'string' || !matchedText.startsWith('@')) continue;
    out.push({ kind: kind as MentionKind, entityId: id, startOffset: start, endOffset: end, matchedText });
    if (out.length >= MAX_MENTIONS) break;
  }
  return out;
}

export const rangesOverlap = (a: { startOffset: number; endOffset: number }, b: { startOffset: number; endOffset: number }): boolean =>
  a.startOffset < b.endOffset && a.endOffset > b.startOffset;

/** Explicit mentions win over automatic name recognition wherever they overlap. */
export function mergeInlineReferences(explicit: Record<string, any>[], automatic: Record<string, any>[]): Record<string, any>[] {
  const kept = automatic.filter((a) => !explicit.some((e) => rangesOverlap(e as any, a as any)));
  return [...explicit, ...kept].sort((a, b) => a.startOffset - b.startOffset);
}
