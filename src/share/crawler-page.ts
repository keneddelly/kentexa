/**
 * Crawler-readable pages (SEO step 3, owner-approved 2026-12-11).
 *
 * ChatGPT's crawler and many search bots never run JavaScript, so the React app shows them an
 * empty shell. These pure helpers build a real HTML page (text, facts, and schema.org JSON-LD)
 * from data the caller has already checked is public. Nothing here reads the database.
 */

export interface CrawlerFact {
  label: string;
  value: string;
}

export interface CrawlerPageInput {
  title: string;
  description: string;
  url: string; // canonical kentexa.com address
  image: string | null;
  heading: string;
  paragraphs: string[];
  facts: CrawlerFact[];
  jsonLd: Record<string, unknown>[];
  lang?: string;
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const cut = (s: unknown, max: number) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** JSON-LD inside a <script> must not contain a raw "</script" or "<!--": escape "<" as \u003c. */
export const safeJsonLd = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

export function renderCrawlerPage(p: CrawlerPageInput): string {
  const title = esc(cut(p.title, 90));
  const description = esc(cut(p.description, 200));
  const url = esc(p.url);
  const image = p.image ? esc(p.image) : '';
  const paragraphs = p.paragraphs
    .map((t) => cut(t, 1200))
    .filter(Boolean)
    .map((t) => `<p>${esc(t)}</p>`)
    .join('\n');
  const facts = p.facts
    .filter((f) => f.value && String(f.value).trim())
    .map((f) => `<li><strong>${esc(f.label)}:</strong> ${esc(cut(f.value, 300))}</li>`)
    .join('\n');
  const ld = p.jsonLd.map((obj) => `<script type="application/ld+json">${safeJsonLd(obj)}</script>`).join('\n');
  return `<!DOCTYPE html>
<html lang="${esc(p.lang || 'sw')}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<meta name="description" content="${description}" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="KenteXa" />
<meta property="og:url" content="${url}" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${description}" />
${image ? `<meta property="og:image" content="${image}" />\n<meta name="twitter:image" content="${image}" />` : ''}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}" />
<meta name="twitter:title" content="${title}" />
<meta name="twitter:description" content="${description}" />
${ld}
</head>
<body>
<main>
<h1>${esc(cut(p.heading, 160))}</h1>
${paragraphs}
${facts ? `<ul>\n${facts}\n</ul>` : ''}
<p><a href="${url}">Fungua kwenye KenteXa</a></p>
</main>
</body>
</html>`;
}

// ── schema.org builders ───────────────────────────────────────────────

const CTX = 'https://schema.org';

export const profileLd = (o: { name: string; url: string; description?: string; image?: string | null; isBusiness: boolean; location?: string | null }) => ({
  '@context': CTX,
  '@type': 'ProfilePage',
  url: o.url,
  name: o.name,
  mainEntity: {
    '@type': o.isBusiness ? 'Organization' : 'Person',
    name: o.name,
    url: o.url,
    ...(o.description ? { description: cut(o.description, 300) } : {}),
    ...(o.image ? { image: o.image } : {}),
    ...(o.location ? { address: { '@type': 'PostalAddress', addressLocality: o.location, addressCountry: 'TZ' } } : {}),
  },
});

export const serviceLd = (o: { name: string; url: string; description?: string; provider: string; providerUrl?: string; price?: number | null; image?: string | null }) => ({
  '@context': CTX,
  '@type': 'Service',
  name: o.name,
  url: o.url,
  ...(o.description ? { description: cut(o.description, 300) } : {}),
  ...(o.image ? { image: o.image } : {}),
  provider: { '@type': 'Organization', name: o.provider, ...(o.providerUrl ? { url: o.providerUrl } : {}) },
  ...(o.price && o.price > 0 ? { offers: { '@type': 'Offer', price: Math.round(o.price), priceCurrency: 'TZS', url: o.url, availability: 'https://schema.org/InStock' } } : {}),
});

export const creativeWorkLd = (o: { name: string; url: string; description?: string; author: string; authorUrl?: string; image?: string | null; datePublished?: string | null; isSeries?: boolean }) => ({
  '@context': CTX,
  '@type': o.isSeries ? 'CreativeWorkSeries' : 'CreativeWork',
  name: o.name,
  url: o.url,
  ...(o.description ? { description: cut(o.description, 300) } : {}),
  ...(o.image ? { image: o.image } : {}),
  ...(o.datePublished ? { datePublished: o.datePublished } : {}),
  author: { '@type': 'Organization', name: o.author, ...(o.authorUrl ? { url: o.authorUrl } : {}) },
});
