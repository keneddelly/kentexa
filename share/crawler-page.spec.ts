import { renderCrawlerPage, safeJsonLd, profileLd, serviceLd, creativeWorkLd } from './crawler-page';

describe('crawler-page', () => {
  const base = {
    title: 'Duka <script>x</script>',
    description: 'Kuuza & kununua',
    url: 'https://kentexa.com/@duka',
    image: null,
    heading: 'Duka "Bora"',
    paragraphs: ['Karibu <b>kwetu</b>'],
    facts: [{ label: 'Mahali', value: 'Dar es Salaam' }, { label: 'Empty', value: '' }],
    jsonLd: [{ '@context': 'https://schema.org', name: '</script><x>' }],
  };

  it('escapes visible text and attributes', () => {
    const html = renderCrawlerPage(base);
    expect(html).toContain('<title>Duka &lt;script&gt;x&lt;/script&gt;</title>');
    expect(html).toContain('Kuuza &amp; kununua');
    expect(html).toContain('<h1>Duka &quot;Bora&quot;</h1>');
    expect(html).toContain('Karibu &lt;b&gt;kwetu&lt;/b&gt;');
    expect(html).toContain('<link rel="canonical" href="https://kentexa.com/@duka" />');
  });

  it('drops empty facts and uses the summary card without an image', () => {
    const html = renderCrawlerPage(base);
    expect(html).toContain('<strong>Mahali:</strong> Dar es Salaam');
    expect(html).not.toContain('Empty:');
    expect(html).toContain('twitter:card" content="summary"');
    expect(html).not.toContain('og:image');
  });

  it('never lets JSON-LD close its script tag', () => {
    const out = safeJsonLd({ name: '</script><x>&' });
    expect(out).not.toContain('</script');
    expect(out).not.toContain('<');
    expect(JSON.parse(out.replace(/\\u003c/g, '<').replace(/\\u003e/g, '>').replace(/\\u0026/g, '&')).name).toBe('</script><x>&');
  });

  it('builds schema.org types with TZS offers only for a positive price', () => {
    const svc = serviceLd({ name: 'Fundi', url: 'https://kentexa.com/service/1', provider: 'Fundi Ltd', price: 15000 });
    expect(svc['@type']).toBe('Service');
    expect(svc.offers).toMatchObject({ price: 15000, priceCurrency: 'TZS' });
    expect(serviceLd({ name: 'Bure', url: 'u', provider: 'x', price: 0 }).offers).toBeUndefined();
    expect(profileLd({ name: 'A', url: 'u', isBusiness: true }).mainEntity['@type']).toBe('Organization');
    expect(profileLd({ name: 'A', url: 'u', isBusiness: false }).mainEntity['@type']).toBe('Person');
    expect(creativeWorkLd({ name: 'S', url: 'u', author: 'A', isSeries: true })['@type']).toBe('CreativeWorkSeries');
  });
});
