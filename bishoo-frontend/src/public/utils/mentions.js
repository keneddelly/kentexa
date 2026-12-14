// @mentions in a Moment (owner approved 2026-12-14), like Instagram: typing @ offers what can be
// mentioned; the picked name goes into the text and turns blue on the post. The composer keeps
// where each mention sits; every edit moves it, and a mention the writer edits away is dropped.
export const MAX_MENTIONS = 10;

/** The @ being typed at the caret, or null. Names may hold spaces, up to 40 characters. */
export function mentionBeingTyped(text, caret) {
  if (typeof text !== 'string') return null;
  const end = typeof caret === 'number' ? caret : text.length;
  const m = text.slice(0, end).match(/(^|[\s([{])@([^\n@]{1,40})$/u);
  if (!m) return null;
  return { start: end - m[2].length - 1, query: m[2] };
}

/** Puts the picked name in place of the @ being typed, followed by a space. */
export function insertMention(text, typed, item, caret) {
  const end = typeof caret === 'number' ? caret : text.length;
  const before = text.slice(0, typed.start);
  const after = text.slice(end);
  const label = `@${item.title}`;
  const inserted = label + (after.startsWith(' ') ? '' : ' ');
  const mention = {
    kind: item.kind,
    entityId: Number(item.entityId),
    startOffset: before.length,
    endOffset: before.length + label.length,
    matchedText: label,
  };
  return { text: before + inserted + after, caret: before.length + inserted.length, mention };
}

/**
 * Moves each mention to match an edit from oldText to newText. A mention before the edit stays,
 * one after it moves, and one the edit touches is dropped. Anything that no longer reads the same is dropped too.
 */
export function shiftMentions(oldText, newText, mentions) {
  if (!Array.isArray(mentions) || !mentions.length) return [];
  if (oldText === newText) return mentions;
  const minLen = Math.min(oldText.length, newText.length);
  let prefix = 0;
  while (prefix < minLen && oldText[prefix] === newText[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < minLen - prefix && oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]) suffix += 1;
  const oldChangeEnd = oldText.length - suffix;
  const delta = newText.length - oldText.length;
  const out = [];
  for (const m of mentions) {
    if (m.endOffset <= prefix) out.push(m);
    else if (m.startOffset >= oldChangeEnd) out.push({ ...m, startOffset: m.startOffset + delta, endOffset: m.endOffset + delta });
  }
  return out.filter((m) => newText.slice(m.startOffset, m.endOffset) === m.matchedText);
}

/** A saved post's mentions, in the shape the composer keeps while it is being edited. */
export function mentionsFromReferences(references) {
  if (!Array.isArray(references)) return [];
  return references
    .filter((r) => r && r.source === 'mention' && typeof r.matchedText === 'string')
    .map((r) => {
      const isProfile = r.entityType === 'user' || r.entityType === 'business';
      return {
        kind: isProfile ? 'profile' : r.entityType,
        entityId: Number(isProfile ? (r.profileId || r.entityId) : r.entityId),
        startOffset: r.startOffset,
        endOffset: r.endOffset,
        matchedText: r.matchedText,
      };
    });
}

/** What the server receives: only the parts it checks. */
export function mentionsForPayload(mentions) {
  return (Array.isArray(mentions) ? mentions : []).map((m) => ({
    kind: m.kind, entityId: m.entityId, startOffset: m.startOffset, endOffset: m.endOffset, matchedText: m.matchedText,
  }));
}
