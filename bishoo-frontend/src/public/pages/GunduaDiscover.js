import React, { useEffect, useState } from 'react';
import api from '../../api/api';
import WhoToFollow from '../components/WhoToFollow';
import KentexaDirectory, { DIRECTORY } from '../components/KentexaDirectory';
import { getBehaviourVisitorId } from '../hooks/useAnalytics';

/* Gundua (approved mockup, 2026-12-07): the place to discover all of KenteXa, not only
   businesses. Search, the kinds of KenteXa, then a row per kind: people to follow,
   jumuiya to join, businesses, services, products and classifieds. "Ona zote" opens the
   full list of that kind at the bottom of the page. */

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#e6ebef';
const BLUE = '#1d9bf0';
const SECTION_SIZE = 6;

const KINDS = [
  { key: 'people', label: 'Watu', anchor: 'gundua-people', tone: '#eef4ff', ink: '#1d4ed8' },
  { key: 'businesses', label: 'Biashara', anchor: 'gundua-businesses', tone: '#ecfdf3', ink: '#067647' },
  { key: 'services', label: 'Huduma', anchor: 'gundua-services', tone: '#fff7ed', ink: '#c2410c' },
  { key: 'communities', label: 'Jumuiya', anchor: 'gundua-communities', tone: '#f5f3ff', ink: '#6d28d9' },
  { key: 'products', label: 'Bidhaa', anchor: 'gundua-products', tone: '#fdf2f8', ink: '#be185d' },
  { key: 'classifieds', label: 'Matangazo', anchor: 'gundua-classifieds', tone: '#fefce8', ink: '#a16207' },
];

const cardStyle = { width: 168, flexShrink: 0, scrollSnapAlign: 'start', background: '#fff', border: `1px solid ${LINE}`,
  borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column', textAlign: 'left', padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: INK };

function SectionHead({ title, onMore }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px 10px' }}>
      <span style={{ fontSize: 18, fontWeight: 800 }}>{title}</span>
      {onMore && (
        <button type="button" onClick={onMore} style={{ background: 'none', border: 'none', padding: 0, color: BLUE, fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
          Ona zote
        </button>
      )}
    </div>
  );
}

/** A row of the first few items of one KenteXa kind, read from the same lists as Home's catalogue. */
function KindRow({ kind, title, onNavigate, onMore, isLoggedIn }) {
  const [items, setItems] = useState(null);
  const [reasons, setReasons] = useState({});
  const spec = DIRECTORY[kind];
  const recommendationType = kind === 'services' ? 'service' : kind === 'products' ? 'product' : kind === 'businesses' ? 'profile' : null;
  useEffect(() => {
    let alive = true;
    Promise.all([spec.load(0), api.get('/recommendations', { params: { surface: 'gundua' } }).catch(() => null)])
      .then(([res, rec]) => {
        if (!alive) return;
        let list = res?.list || [];
        const ranked = recommendationType ? (rec?.data?.items || []).filter((x) => x.type === recommendationType) : [];
        if (ranked.length) {
          setReasons(Object.fromEntries(ranked.map((x) => [Number(x.id), x.reason || ''])));
          const order = new Map(ranked.map((x, i) => [Number(x.id), i]));
          list = [...list].sort((a, b) => (order.get(Number(a.id)) ?? 9999) - (order.get(Number(b.id)) ?? 9999));
          api.post('/recommendations/impressions', { surface: 'gundua', items: ranked.slice(0, SECTION_SIZE).map((x) => ({ type: x.type, id: x.id, rank: x.rank })) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {});
        }
        setItems(list.slice(0, SECTION_SIZE));
      })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, [kind, spec, isLoggedIn, recommendationType]);
  if (!items || items.length === 0) return null;
  return (
    <div id={`gundua-${kind}`}>
      <SectionHead title={title} onMore={() => onMore(kind)} />
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', padding: '0 16px 4px', scrollSnapType: 'x proximity', scrollbarWidth: 'none' }}>
        {items.map((it) => {
          const c = spec.card(it);
          return (
            <button key={c.key} type="button" onClick={() => { if (recommendationType) api.post('/recommendations/click', { surface: 'gundua', type: recommendationType, id: Number(it.id) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {}); onNavigate(c.page, c.params); }} style={cardStyle}>
              <span style={{ height: 120, background: '#f1f5f9', display: 'block', overflow: 'hidden' }}>
                {c.image && <img src={c.image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              </span>
              <span style={{ padding: 10, display: 'block', minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                <span style={{ display: 'block', fontSize: 13, fontWeight: 700, marginTop: 4 }}>{c.line}</span>
                <span style={{ display: 'block', fontSize: 12, color: MUTED, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.sub}</span>
                {reasons[it.id] && <span style={{ display: 'block', fontSize: 11, color: '#1d4ed8', marginTop: 4 }}>{reasons[it.id]}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Jumuiya to join: the first few open communities, joined from the card's own button. */
function CommunitiesRow({ isLoggedIn, onNavigate, onMore }) {
  const [items, setItems] = useState(null);
  const [reasons, setReasons] = useState({});
  useEffect(() => {
    let alive = true;
    Promise.all([api.get('/communities'), api.get('/recommendations', { params: { surface: 'jumuiya' } }).catch(() => null)])
      .then(([r, rec]) => {
        if (!alive) return;
        let list = (Array.isArray(r?.data) ? r.data : []).filter((c) => !c.myStatus);
        const ranked = (rec?.data?.items || []).filter((x) => x.type === 'community');
        if (ranked.length) {
          setReasons(Object.fromEntries(ranked.map((x) => [Number(x.id), x.reason || ''])));
          const order = new Map(ranked.map((x, i) => [Number(x.id), i]));
          list = [...list].sort((a, b) => (order.get(Number(a.id)) ?? 9999) - (order.get(Number(b.id)) ?? 9999));
          api.post('/recommendations/impressions', { surface: 'jumuiya', items: ranked.slice(0, SECTION_SIZE).map((x) => ({ type: x.type, id: x.id, rank: x.rank })) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {});
        }
        setItems(list.slice(0, SECTION_SIZE));
      })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, []);
  const join = async (c) => {
    if (!isLoggedIn) { onNavigate('PublicLogin'); return; }
    try {
      const r = await api.post(`/communities/${c.id}/join`);
      api.post('/recommendations/click', { surface: 'jumuiya', type: 'community', id: Number(c.id) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {});
      setItems((prev) => prev.map((x) => (x.id === c.id ? { ...x, ...r.data } : x)));
    } catch { /* stays as it was */ }
  };
  if (!items || items.length === 0) return null;
  return (
    <div id="gundua-communities">
      <SectionHead title="Jumuiya za kujiunga" onMore={() => onMore('communities')} />
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', padding: '0 16px 4px', scrollbarWidth: 'none' }}>
        {items.map((c) => {
          const joined = c.myStatus === 'active';
          const pending = c.myStatus === 'pending';
          return (
            <div key={c.id} data-testid={`gundua-community-${c.id}`} style={{ ...cardStyle, padding: 12, gap: 8 }}>
              <button type="button" onClick={() => onNavigate(`Community-${c.id}`)} style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: INK }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                <span style={{ display: 'block', fontSize: 12, color: MUTED, marginTop: 4 }}>Wanachama {Number(c.memberCount || 0).toLocaleString('en-US')}</span>
                {reasons[c.id] && <span style={{ display: 'block', fontSize: 11, color: '#1d4ed8', marginTop: 4 }}>{reasons[c.id]}</span>}
              </button>
              <button type="button" disabled={joined || pending} onClick={() => join(c)}
                style={{ marginTop: 'auto', height: 34, borderRadius: 10, cursor: joined || pending ? 'default' : 'pointer', fontFamily: 'inherit', fontWeight: 800, fontSize: 13,
                  background: joined || pending ? '#fff' : '#2563eb', color: joined || pending ? INK : '#fff', border: joined || pending ? `1px solid ${LINE}` : 'none' }}>
                {joined ? 'Umejiunga' : pending ? 'Ombi limetumwa' : c.joinPolicy === 'request' ? 'Omba kujiunga' : 'Jiunge'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function GunduaDiscover({ onNavigate = () => {}, isLoggedIn = false }) {
  const [openKind, setOpenKind] = useState(null); // full list shown at the bottom
  const jump = (anchor) => document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const more = (kind) => {
    // Jumuiya have their own full page; the other kinds open their full list below.
    if (kind === 'communities') { onNavigate('JumuiyaHome'); return; }
    setOpenKind(kind);
    setTimeout(() => document.getElementById('gundua-full')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  return (
    <main style={{ background: '#f7f9fc', minHeight: '100vh', color: INK, fontFamily: 'inherit' }}>
      <div style={{ background: '#fff', borderBottom: `1px solid ${LINE}`, padding: '14px 16px 12px' }}>
        <div style={{ maxWidth: 1120, margin: '0 auto' }}>
          <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: -0.4, marginBottom: 10 }}>Gundua</div>
          <button type="button" onClick={() => onNavigate('Search')} aria-label="Tafuta KenteXa"
            style={{ width: '100%', height: 44, border: '1px solid #d8deea', borderRadius: 12, background: '#f7f9fc', display: 'flex', alignItems: 'center', padding: '0 14px', color: MUTED, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
            Tafuta watu, biashara, huduma, jumuiya...
          </button>
        </div>
      </div>

      {/* The kinds of KenteXa: the way to discover each feature */}
      <div style={{ background: '#fff', padding: '14px 16px', display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 12 }}>
        {KINDS.map((k) => (
          <button key={k.key} type="button" onClick={() => jump(k.anchor)}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700, color: '#344054' }}>
            <span style={{ width: 52, height: 52, borderRadius: 16, background: k.tone, color: k.ink, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 14 }}>{k.label.slice(0, 2)}</span>
            {k.label}
          </button>
        ))}
      </div>

      <div style={{ padding: '16px 0 40px', display: 'flex', flexDirection: 'column', gap: 22, maxWidth: 1120, margin: '0 auto' }}>
        <div id="gundua-people">
          <WhoToFollow isLoggedIn={isLoggedIn} onNavigate={onNavigate} endpoint="/profiles/directory/people" limit={12} title="Watu wa kufuata" showMore={false} personalizedSurface="wafuate" />
        </div>
        <CommunitiesRow isLoggedIn={isLoggedIn} onNavigate={onNavigate} onMore={more} />
        <KindRow kind="businesses" title="Biashara" onNavigate={onNavigate} onMore={more} isLoggedIn={isLoggedIn} />
        <KindRow kind="services" title="Huduma mpya" onNavigate={onNavigate} onMore={more} isLoggedIn={isLoggedIn} />
        <KindRow kind="products" title="Bidhaa mpya" onNavigate={onNavigate} onMore={more} isLoggedIn={isLoggedIn} />
        <KindRow kind="classifieds" title="Matangazo mapya" onNavigate={onNavigate} onMore={more} />

        <div style={{ margin: '0 16px', background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: 16 }}>
          <div style={{ fontWeight: 800, fontSize: 15 }}>Una kitu cha kushiriki?</div>
          <div style={{ fontSize: 13, color: '#475467', marginTop: 4, lineHeight: 1.5 }}>Andika chapisho, weka bidhaa au anzisha jumuiya.</div>
          <button type="button" onClick={() => onNavigate(isLoggedIn ? 'CreateCommunity' : 'PublicLogin')}
            style={{ marginTop: 12, height: 42, width: '100%', borderRadius: 12, border: 'none', background: INK, color: '#fff', fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
            Anza sasa
          </button>
        </div>

        {openKind && (
          <div id="gundua-full" style={{ padding: '0 16px' }}>
            <KentexaDirectory kind={openKind} onNavigate={onNavigate} />
          </div>
        )}
      </div>
    </main>
  );
}
