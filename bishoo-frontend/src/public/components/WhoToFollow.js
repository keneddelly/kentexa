import React, { useEffect, useState } from 'react';
import api from '../../api/api';
import { getBehaviourVisitorId } from '../hooks/useAnalytics';

/**
 * "Wafuate" (owner 2026-10-26): businesses, offices, transport, service providers and
 * people to follow. Shown as a horizontal tray of profile cards, like Facebook's
 * "People you may know" (owner 2026-12-07). The server leaves out the viewer's own
 * profiles and the ones they already follow; KenteXa first, then their town, verified, popular.
 */
const KIND = { business: 'Biashara', hub: 'Ofisi ya usafirishaji', transport_provider: 'Usafiri', service_provider: 'Huduma',
  agent: 'Wakala', personal: 'Mtu' };
const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#e6ebef';

// Random order each time the tray loads (owner 2026-12-07: no ranking by group).
const shuffled = (items) => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

export default function WhoToFollow({ isLoggedIn, onNavigate, city, limit = 3, endpoint = '/profiles/suggestions', title = 'Wafuate', showMore = true, personalizedSurface = null }) {
  const [list, setList] = useState(null);
  const [following, setFollowing] = useState({});
  const [reasons, setReasons] = useState({});
  useEffect(() => {
    Promise.all([
      api.get(endpoint, { params: endpoint === '/profiles/suggestions' ? { limit, ...(city ? { city } : {}) } : { limit } }),
      personalizedSurface ? api.get('/recommendations', { params: { surface: personalizedSurface } }).catch(() => null) : Promise.resolve(null),
    ]).then(([r, rec]) => {
        const all = Array.isArray(r.data) ? r.data : [];
        const ranked = rec?.data?.items || [];
        if (ranked.length) {
          setReasons(Object.fromEntries(ranked.filter((x) => x.type === 'profile').map((x) => [Number(x.id), x.reason || ''])));
          const order = new Map(ranked.filter((x) => x.type === 'profile').map((x) => [Number(x.id), Number(x.rank)]));
          all.sort((a, b) => (order.get(Number(a.id)) ?? 9999) - (order.get(Number(b.id)) ?? 9999));
          api.post('/recommendations/impressions', { surface: personalizedSurface, items: ranked.filter((x) => x.type === 'profile').slice(0, limit).map((x) => ({ type: x.type, id: x.id, rank: x.rank })) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {});
          setList(all.slice(0, limit));
          return;
        }
        // Contributors come first; inside each group the order is random (owner 2026-12-07).
        setList([...shuffled(all.filter((p) => p.isContributor)), ...shuffled(all.filter((p) => !p.isContributor))]);
      })
      .catch(() => setList([]));
  }, [city, limit, endpoint, isLoggedIn, personalizedSurface]);
  if (!list || list.length === 0) return null;

  const follow = async (p) => {
    if (!isLoggedIn) { onNavigate('PublicLogin'); return; }
    try {
      const res = await api.post(`/profiles/${p.id}/follow`);
      if (personalizedSurface) api.post('/recommendations/click', { surface: personalizedSurface, type: 'profile', id: Number(p.id) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {});
      setFollowing((f) => ({ ...f, [p.id]: res.data?.following ?? !f[p.id] }));
    } catch { /* stays as it was */ }
  };
  const open = (p) => { if (personalizedSurface) api.post('/recommendations/click', { surface: personalizedSurface, type: 'profile', id: Number(p.id) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {}); onNavigate(`CommerceProfile-${p.ownerId}`, { commerceProfileId: p.id }); };

  return (
    <section aria-label={title} data-testid="who-to-follow"
      style={{ padding: '14px 0 16px', borderBottom: `1px solid ${LINE}`, background: '#ffffff', color: INK }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px 10px' }}>
        <span style={{ fontSize: 20, fontWeight: 800 }}>{title}</span>
        {showMore && (
          <button type="button" onClick={() => onNavigate('Stores')}
            style={{ background: 'none', border: 'none', padding: 0, color: '#1d9bf0', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
            Ona zote
          </button>
        )}
      </div>
      <div data-testid="who-to-follow-tray"
        style={{ display: 'flex', gap: 10, overflowX: 'auto', padding: '0 16px 4px', scrollSnapType: 'x proximity', scrollbarWidth: 'none' }}>
        {list.map((p) => {
          const isFollowing = !!following[p.id];
          const sub = [p.category || KIND[p.type], p.location].filter(Boolean).join(' · ');
          return (
            <article key={p.id} data-testid={`who-to-follow-card-${p.id}`}
              style={{ width: 176, flexShrink: 0, scrollSnapAlign: 'start', border: `1px solid ${LINE}`, borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column', background: '#fff' }}>
              <button type="button" onClick={() => open(p)} aria-label={p.displayName}
                style={{ height: 168, border: 'none', padding: 0, cursor: 'pointer', background: INK, color: '#fff', fontWeight: 800, fontSize: 44,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                {p.photoUrl ? <img src={p.photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (p.displayName || 'K').charAt(0).toUpperCase()}
              </button>
              <div style={{ padding: '10px 10px 0', flex: 1, minWidth: 0 }}>
                <button type="button" onClick={() => open(p)}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, maxWidth: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: INK, fontSize: 14, fontWeight: 700, textAlign: 'left' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.displayName}</span>
                  {p.isVerified && (
                    <svg width="14" height="14" viewBox="0 0 24 24" role="img" aria-label="Imethibitishwa" style={{ flexShrink: 0 }}>
                      <path fill="#1d4ed8" d="M12 1l2.6 2.1 3.3-.4 1.1 3.2 3 1.6-.9 3.2.9 3.2-3 1.6-1.1 3.2-3.3-.4L12 23l-2.6-2.1-3.3.4-1.1-3.2-3-1.6.9-3.2-.9-3.2 3-1.6 1.1-3.2 3.3.4z" />
                      <path d="M7.5 12.2l3 3 6-6" fill="none" stroke="#ffffff" strokeWidth="2.2" />
                    </svg>
                  )}
                </button>
                <div style={{ fontSize: 12, color: MUTED, marginTop: 2, minHeight: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>
                {reasons[p.id] && <div style={{ fontSize: 11, color: '#1d4ed8', marginTop: 5, lineHeight: 1.3 }}>{reasons[p.id]}</div>}
              </div>
              <div style={{ padding: 10 }}>
                <button type="button" onClick={() => follow(p)} aria-pressed={isFollowing}
                  style={{ width: '100%', height: 34, borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700, fontSize: 14,
                    border: isFollowing ? `1px solid #cfd9de` : 'none', background: isFollowing ? '#fff' : '#1d9bf0', color: isFollowing ? INK : '#fff' }}>
                  {isFollowing ? 'Unafuata' : 'Fuata'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
