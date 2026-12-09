/**
 * SeriesProductAccess.js — the creator's control to link a digital product (a book) to a series.
 * Only a seller who may manage products sees it: the server decides (GET /products/my/products
 * answers 403 otherwise), so the section stays hidden for everyone else. The first `freeCount`
 * episodes stay open; the rest are locked to buyers. Sales come from GET /series/my/:id/sales.
 */
import React, { useEffect, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';

const input = { boxSizing: 'border-box', padding: '9px 11px', borderRadius: 10, border: '1px solid #cfd9de', fontSize: 14, fontFamily: 'inherit', background: '#fff', color: INK };
const btn = (dark, busy) => ({ height: 38, padding: '0 16px', borderRadius: 19, border: dark ? 'none' : '1px solid #cfd9de', background: dark ? INK : '#fff',
  color: dark ? '#fff' : INK, fontWeight: 700, fontSize: 14, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1, fontFamily: 'inherit' });
const err = (e, fallback) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(', ') : (m || fallback);
};
const money = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });

export default function SeriesProductAccess({ seriesId, access, onSaved }) {
  const [products, setProducts] = useState(null); // null: loading, []: none or not allowed
  const [allowed, setAllowed] = useState(true);
  const [productId, setProductId] = useState(access?.productId ? String(access.productId) : '');
  const [freeCount, setFreeCount] = useState(String(access?.freeCount ?? 0));
  const [sales, setSales] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => api.get('/products/my/products'))
      .then((r) => {
        if (!live) return;
        const list = Array.isArray(r?.data) ? r.data : (r?.data?.items || []);
        setProducts(list.filter((p) => p.productType === 'digital'));
      })
      .catch(() => { if (live) { setAllowed(false); setProducts([]); } });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!access?.productId) { setSales(null); return undefined; }
    let live = true;
    Promise.resolve().then(() => api.get(`/series/my/${seriesId}/sales`))
      .then((r) => { if (live) setSales(r?.data || null); })
      .catch(() => { if (live) setSales(null); });
    return () => { live = false; };
  }, [seriesId, access?.productId]);

  // Hidden for anyone the server does not authorize as a product manager.
  if (!allowed || products === null || products.length === 0) return null;

  const save = async (unlink) => {
    setBusy(true); setMsg('');
    try {
      const body = unlink ? { productId: null } : { productId: Number(productId), freeCount: Math.max(0, Math.floor(Number(freeCount) || 0)) };
      const r = await api.put(`/series/my/${seriesId}/access`, body);
      setMsg(unlink ? 'Kitabu kimeondolewa.' : 'Imehifadhiwa.');
      if (r?.data && onSaved) onSaved(r.data);
    } catch (e) {
      setMsg(err(e, 'Imeshindikana kuhifadhi'));
    } finally { setBusy(false); }
  };

  const linked = Boolean(access?.productId);
  return (
    <div data-testid="series-product-access" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span style={{ fontSize: 13, fontWeight: 800, color: INK }}>Kitabu cha kidijitali</span>
      <span style={{ fontSize: 13, color: MUTED }}>Unganisha kitabu kwenye mfululizo. Sehemu za mwanzo zinabaki bure; zilizobaki zinafunguliwa kwa wanaonunua kitabu.</span>
      <select value={productId} onChange={(e) => setProductId(e.target.value)} data-testid="series-access-product" style={input}>
        <option value="">Chagua kitabu</option>
        {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: INK }}>
        Sehemu za bure
        <input type="number" min="0" value={freeCount} onChange={(e) => setFreeCount(e.target.value)} data-testid="series-access-free" style={{ ...input, width: 90 }} />
      </label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" disabled={busy || !productId} onClick={() => save(false)} style={btn(true, busy)} data-testid="series-access-save">Hifadhi</button>
        {linked && <button type="button" disabled={busy} onClick={() => save(true)} style={btn(false, busy)} data-testid="series-access-unlink">Ondoa kitabu</button>}
      </div>
      {msg && <span role="status" data-testid="series-access-msg" style={{ fontSize: 13, color: MUTED }}>{msg}</span>}
      {linked && sales && (
        <div data-testid="series-sales" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 4 }}>
          {[['Wanunuzi', sales.buyers], ['Oda', sales.orders], ['Kipato chako', money(sales.earned)]].map(([k, v]) => (
            <div key={k} style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: '10px 12px', minWidth: 0 }}>
              <div style={{ fontSize: 12, color: MUTED }}>{k}</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: INK, overflowWrap: 'anywhere' }}>{v}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
