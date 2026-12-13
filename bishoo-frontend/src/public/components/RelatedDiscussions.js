/**
 * RelatedDiscussions.js — discovery continues after a shared/Google landing post.
 * Recommendations are personalized when available; the fallback always gives guests
 * useful next destinations instead of ending the page at the post.
 */
import React, { useEffect, useState } from 'react';
import api from '../../api/api';
import { formatName } from '../utils/kentexaText';
import { ThreadCard } from './DiscussionCard';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';
const buttonStyle = {
  minHeight: 42, padding: '0 14px', borderRadius: 10, border: `1px solid #cfd9de`,
  background: '#fff', color: INK, fontSize: 14, fontWeight: 700, cursor: 'pointer',
  fontFamily: 'inherit',
};

function RelatedItemsSection({ testId, label, heading, note, items, prefix, route, onNavigate }) {
  if (!items.length) return null;
  return (
    <section aria-label={label} data-testid={testId}>
      <h2 style={{ margin: 0, padding: '14px 16px 6px', fontSize: 17, fontWeight: 800, color: INK }}>{heading}</h2>
      <p style={{ margin: '0 16px 8px', color: MUTED, fontSize: 13 }}>{note}</p>
      {items.map((it) => (
        <button key={it.id} type="button" data-testid={`${prefix}-${it.id}`}
          onClick={() => onNavigate(`${route}-${it.id}`)}
          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', border: 'none', borderBottom: `1px solid ${LINE}`,
            background: '#fff', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
          {it.images?.[0] ? <img src={it.images[0]} alt="" loading="lazy" style={{ width: 46, height: 46, borderRadius: 12, objectFit: 'cover', flexShrink: 0 }} /> :
            <span aria-hidden="true" style={{ width: 46, height: 46, borderRadius: 12, background: '#f1f5f9', flexShrink: 0 }} />}
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: 2 }}>
            <b style={{ fontSize: 15, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</b>
            <span style={{ fontSize: 13, color: MUTED }}>{[it.price != null ? `TSh ${Number(it.price).toLocaleString('en-US')}` : '', formatName(it.displayName || '')].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
      ))}
    </section>
  );
}

/** "Endelea na mfululizo": the next episodes of the series this post belongs to, shown first. */
function SeriesNext({ series, onNavigate }) {
  const next = Array.isArray(series?.next) ? series.next : [];
  if (!next.length) return null;
  return (
    <section aria-label="Endelea na mfululizo" data-testid="related-series"
      style={{ background: '#fff', borderBottom: `8px solid ${LINE}` }}>
      <h2 style={{ margin: 0, padding: '14px 16px 4px', fontSize: 17, fontWeight: 800, color: INK }}>Endelea na mfululizo</h2>
      <p style={{ margin: '0 16px 8px', color: MUTED, fontSize: 13 }}>
        {formatName(series.title || '')} · Sehemu {series.number} kati ya {series.total}
      </p>
      {next.map((ep) => (
        <button key={ep.postId} type="button" data-testid={`related-series-next-${ep.postId}`}
          onClick={() => onNavigate(`PostDetail-${ep.postId}`)}
          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', border: 'none', borderBottom: `1px solid ${LINE}`,
            background: '#fff', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
          {ep.cover ? <img src={ep.cover} alt="" loading="lazy" style={{ width: 46, height: 46, borderRadius: 12, objectFit: 'cover', flexShrink: 0 }} /> :
            <span aria-hidden="true" style={{ width: 46, height: 46, borderRadius: 12, background: '#eef2ff', color: '#1d4ed8', display: 'grid', placeItems: 'center', fontWeight: 800, flexShrink: 0 }}>{ep.number}</span>}
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: 2 }}>
            <span style={{ fontSize: 12, color: MUTED }}>Sehemu {ep.number}</span>
            <b style={{ fontSize: 15, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ep.title || `Sehemu ${ep.number}`}</b>
            {ep.locked && <span style={{ fontSize: 13, color: MUTED }}>Sehemu hii imefungwa</span>}
          </span>
          <span style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 700, color: INK, border: '1px solid #cfd9de', borderRadius: 999, padding: '6px 14px', flexShrink: 0 }}>
            {ep.locked ? 'Fungua' : 'Soma'}
          </span>
        </button>
      ))}
      {series.path && (
        <button type="button" data-testid="related-series-all" onClick={() => onNavigate(`Series-${series.id}`)}
          style={{ ...buttonStyle, margin: '10px 16px 14px' }}>Tazama mfululizo wote</button>
      )}
    </section>
  );
}

export default function RelatedDiscussions({ postId, onNavigate }) {
  const [data, setData] = useState(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    setData(null);
    setLoaded(false);
    Promise.resolve()
      .then(() => api.get(`/feed/${postId}/related`))
      .then((r) => { if (alive) setData(r?.data || {}); })
      .catch(() => { if (alive) setData({}); })
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [postId]);

  const discussions = Array.isArray(data?.discussions) ? data.discussions : [];
  const communities = Array.isArray(data?.communities) ? data.communities : [];
  const businesses = Array.isArray(data?.businesses) ? data.businesses : [];
  const ads = Array.isArray(data?.ads) ? data.ads : [];
  const products = Array.isArray(data?.products) ? data.products : [];
  const services = Array.isArray(data?.services) ? data.services : [];
  const series = data?.series && Array.isArray(data.series.next) && data.series.next.length ? data.series : null;
  const hasRecommendations = Boolean(series) || discussions.length > 0 || communities.length > 0 || businesses.length > 0 || ads.length > 0 || products.length > 0 || services.length > 0;
  const h = { margin: 0, padding: '14px 16px 6px', fontSize: 17, fontWeight: 800, color: INK };
  return (
    <div data-testid="related" style={{ borderTop: `8px solid ${LINE}`, background: '#fff' }}>
      <SeriesNext series={series} onNavigate={onNavigate} />
      {discussions.length > 0 && (
        <section aria-label="Mijadala zaidi">
          <h2 style={{ ...h, background: '#eef1f4', paddingBottom: 10 }}>Mijadala zaidi</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '6px 12px 12px', background: '#eef1f4' }}>
            {discussions.map((p) => (
              <ThreadCard key={p.id} post={p} showCommunity testId={`related-post-${p.id}`} onOpen={() => onNavigate(`PostDetail-${p.id}`)} />
            ))}
          </div>
        </section>
      )}
      <RelatedItemsSection testId="related-ads" label="Matangazo yanayohusiana" heading="Matangazo yanayohusiana"
        note="Matangazo kutoka biashara zinazolingana na mada hii." items={ads} prefix="related-ad" route="ClassifiedDetail" onNavigate={onNavigate} />
      <RelatedItemsSection testId="related-products" label="Bidhaa zinazohusiana" heading="Bidhaa zinazohusiana"
        note="Bidhaa zinazopatikana sasa kutoka biashara zinazolingana na mada hii." items={products} prefix="related-product" route="ProductDetail" onNavigate={onNavigate} />
      <RelatedItemsSection testId="related-services" label="Huduma zinazohusiana" heading="Huduma zinazohusiana"
        note="Huduma kutoka biashara zinazolingana na mada hii." items={services} prefix="related-service" route="ServiceDetail" onNavigate={onNavigate} />
      {businesses.length > 0 && (
        <section aria-label="Biashara zinazohusiana na mada hii">
          <h2 style={h}>Biashara zinazohusiana na mada hii</h2>
          <p style={{ margin: '0 16px 8px', color: MUTED, fontSize: 13 }}>Biashara zilizolinganishwa na mada hii kwa kutumia taarifa zao za umma.</p>
          {businesses.map((b) => (
            <button key={b.id} type="button" data-testid={`related-business-${b.id}`}
              onClick={() => b.ownerId && onNavigate(`CommerceProfile-${b.ownerId}`, { commerceProfileId: b.id })}
              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', border: 'none', borderBottom: `1px solid ${LINE}`,
                background: '#fff', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
              {b.photoUrl ? <img src={b.photoUrl} alt="" loading="lazy" style={{ width: 46, height: 46, borderRadius: 12, objectFit: 'cover', flexShrink: 0 }} /> :
                <span aria-hidden="true" style={{ width: 46, height: 46, borderRadius: 12, background: '#eef2ff', color: '#1d4ed8', display: 'grid', placeItems: 'center', fontWeight: 800, flexShrink: 0 }}>{formatName(b.displayName).charAt(0).toUpperCase()}</span>}
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: 2 }}>
                <b style={{ fontSize: 15, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{formatName(b.displayName)}</b>
                <span style={{ fontSize: 13, color: MUTED }}>{[b.category, b.location].filter(Boolean).join(' · ') || 'Biashara kwenye Kentexa'}</span>
              </span>
              {b.isVerified && <span aria-label="Imethibitishwa" style={{ marginLeft: 'auto', color: '#2563eb', fontSize: 13, fontWeight: 700, flexShrink: 0 }}>Imethibitishwa</span>}
            </button>
          ))}
        </section>
      )}
      {communities.length > 0 && (
        <section aria-label="Jumuiya zinazofanana">
          <h2 style={h}>Jumuiya zinazofanana</h2>
          {communities.map((c) => (
            <button key={c.id} type="button" data-testid={`related-community-${c.id}`} onClick={() => onNavigate(`Community-${c.id}`)}
              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', border: 'none', borderBottom: `1px solid ${LINE}`,
                background: '#fff', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
              <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 10, background: INK, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, flexShrink: 0 }}>
                {formatName(c.name).charAt(0).toUpperCase()}
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <b style={{ fontSize: 15, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{formatName(c.name)}</b>
                <span style={{ fontSize: 13, color: MUTED }}>wanachama {Number(c.memberCount || 0).toLocaleString('en-US')}</span>
              </span>
              <span style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 700, color: INK, border: '1px solid #cfd9de', borderRadius: 999, padding: '6px 14px', flexShrink: 0 }}>Tazama</span>
            </button>
          ))}
        </section>
      )}
      <section aria-label="Endelea kugundua Kentexa" data-testid="discovery-fallback"
        style={{ padding: '16px', borderTop: `1px solid ${LINE}`, background: '#f8fafc' }}>
        <h2 style={{ ...h, padding: '0 0 6px' }}>Endelea kugundua Kentexa</h2>
        <p style={{ margin: '0 0 12px', color: MUTED, fontSize: 14, lineHeight: 1.5 }}>
          {hasRecommendations
            ? 'Chunguza biashara, huduma na mijadala mingine ndani ya mtandao wa Kentexa.'
            : loaded
              ? 'Bado hatujapata mapendekezo yanayolingana moja kwa moja na chapisho hili. Unaweza kuendelea kugundua biashara na jumuiya nyingine.'
              : 'Tunatafuta mijadala, biashara na jumuiya zinazohusiana na chapisho hili.'}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" data-testid="discover-businesses" style={buttonStyle} onClick={() => onNavigate('Stores')}>Gundua biashara</button>
          <button type="button" data-testid="discover-communities" style={buttonStyle} onClick={() => onNavigate('JumuiyaHome')}>Tembelea Jumuiya</button>
          <button type="button" data-testid="discover-home" style={buttonStyle} onClick={() => onNavigate('Home')}>Mwanzo wa Kentexa</button>
        </div>
      </section>
    </div>
  );
}
