/**
 * SalesTray.js — the "Ofa" tray on Home (owner approved 2026-12-12): a horizontal, swipeable
 * row of live sales on products, services and classified flash sales. Public (no sign-in).
 * Hidden when there are no offers. A card opens its item page; the shop name is shown on it.
 */
import React, { useEffect, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';
const SALE = '#b91c1c';
const tzs = (n) => `TZS ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

const countdown = (endsAt, now = Date.now()) => {
  if (!endsAt) return 'Ofa ya muda usio na kikomo';
  const ms = new Date(endsAt).getTime() - now;
  if (!(ms > 0)) return '';
  const h = Math.floor(ms / 3600000);
  if (h >= 48) return `Inaisha baada ya siku ${Math.floor(h / 24)}`;
  if (h >= 1) return `Inaisha baada ya saa ${h}`;
  return `Inaisha baada ya dakika ${Math.max(1, Math.floor(ms / 60000))}`;
};

const routeFor = (item) => {
  if (item.kind === 'product') return `ProductDetail-${item.id}`;
  if (item.kind === 'service') return `ServiceDetail-${item.id}`;
  return `ClassifiedDetail-${item.id}`;
};

export default function SalesTray({ onNavigate }) {
  const [items, setItems] = useState([]);

  useEffect(() => {
    let alive = true;
    api.get('/sales/offers', { params: { limit: 10 } })
      .then((r) => { if (alive) setItems(Array.isArray(r?.data?.items) ? r.data.items : []); })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, []);

  if (!items.length) return null;

  return (
    <section data-testid="sales-tray" aria-label="Ofa" style={{ padding: '12px 0 4px', borderBottom: `1px solid ${LINE}` }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '0 16px 8px' }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: INK }}>Ofa</h2>
        <span style={{ fontSize: 13, color: MUTED }}>Punguzo la sasa</span>
      </div>
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', scrollSnapType: 'x mandatory', padding: '0 16px 8px', WebkitOverflowScrolling: 'touch' }}>
        {items.map((it) => {
          const off = it.regularPrice > 0 ? Math.round((1 - it.salePrice / it.regularPrice) * 100) : 0;
          const left = countdown(it.endsAt);
          return (
            <button key={`${it.kind}-${it.id}`} type="button" onClick={() => onNavigate && onNavigate(routeFor(it))}
              aria-label={`${it.title}, ${tzs(it.salePrice)}`} data-testid="sales-tray-card"
              style={{ flex: '0 0 150px', scrollSnapAlign: 'start', minWidth: 0, textAlign: 'left', padding: 0, border: `1px solid ${LINE}`,
                borderRadius: 14, overflow: 'hidden', background: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
              <div style={{ position: 'relative', aspectRatio: '4 / 5', background: '#f1f5f9' }}>
                {it.image
                  ? <img src={it.image} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                  : null}
                {off > 0 && (
                  <span style={{ position: 'absolute', top: 8, left: 8, padding: '2px 8px', borderRadius: 10, background: SALE, color: '#fff', fontSize: 12, fontWeight: 800 }}>-{off}%</span>
                )}
              </div>
              <div style={{ padding: '8px 10px 10px' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: SALE }}>{tzs(it.salePrice)}</div>
                {it.regularPrice > it.salePrice && (
                  <div style={{ fontSize: 12, color: MUTED, textDecoration: 'line-through' }}>{tzs(it.regularPrice)}</div>
                )}
                {it.owner && <div style={{ fontSize: 12, color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.owner}</div>}
                {left && <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>{left}</div>}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
