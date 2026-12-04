// Links in text (owner 2026-12-04): a link typed into a message, comment or post is clickable.
// Only web addresses are linked: http(s):// links and bare kentexa.com / www. links.
// Trailing punctuation (a full stop or bracket after the link) is not part of the link.
const URL_RE = /(https?:\/\/[^\s<>"']+|(?:www\.)[^\s<>"']+|(?:[a-z0-9-]+\.)*kentexa\.com(?:\/[^\s<>"']*)?)/gi;
const TRAIL = /[.,!?;:)\]}]+$/;

/** Splits text into [{ text }] and [{ text, url }] pieces, in order. */
export function splitLinks(text) {
  const src = String(text ?? '');
  const out = [];
  let last = 0;
  for (const m of src.matchAll(URL_RE)) {
    let raw = m[0];
    const trail = raw.match(TRAIL);
    if (trail) raw = raw.slice(0, raw.length - trail[0].length);
    if (!raw) continue;
    const start = m.index;
    if (start > last) out.push({ text: src.slice(last, start) });
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    out.push({ text: raw, url: href });
    last = start + raw.length;
  }
  if (last < src.length) out.push({ text: src.slice(last) });
  return out;
}
