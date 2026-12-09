/**
 * SeriesProductAccess.js — the creator's control to link a digital product (a book) to a series.
 * Everyone who manages a series sees it. The server decides what they can do:
 *   - not a seller (or not allowed to manage products): the steps to become a seller, with a button
 *     to the seller application (BecomeSeller);
 *   - a seller without a digital product: the step to add one, with a button to the product page;
 *   - a seller with a digital product: link it, set the free episodes, and see sales.
 * The first `freeCount` episodes stay open; the rest are locked to buyers.
 */
import React, { useEffect, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';
const BLUE = '#1d4ed8';

const input = { boxSizing: 'border-box', padding: '9px 11px', borderRadius: 10, border: '1px solid #cfd9de', fontSize: 14, fontFamily: 'inherit', background: '#fff', color: INK };
const btn = (dark, busy) => ({ height: 38, padding: '0 16px', borderRadius: 19, border: dark ? 'none' : '1px solid #cfd9de', background: dark ? INK : '#fff',
  color: dark ? '#fff' : INK, fontWeight: 700, fontSize: 14, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1, fontFamily: 'inherit' });
const err = (e, fallback) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(', ') : (m || fallback);
};
const money = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });

const SELLER_STEPS = [
  'Omba kuwa muuzaji wa KenteXa na ujaze taarifa za biashara yako.',
  'Subiri KenteXa ithibitishe ombi lako.',
  'Ongeza kitabu chako kama bidhaa ya kidijitali (faili la PDF au EPUB).',
  'Rudi kwenye mfululizo huu, chagua kitabu, kisha weka sehemu za bure.',
];

function Steps({ onNavigate, page, cta, title, steps, active }) {
  return (
    <div data-testid="series-product-steps" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span style={{ fontSize: 13, fontWeight: 800, color: INK }}>{title}</span>
      <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, lineHeight: '20px', color: INK }}>
        {steps.map((t, i) => <li key={t} style={{ fontWeight: i === active ? 800 : 400, color: i === active ? INK : MUTED }}>{t}</li>)}
      </ol>
      <button type="button" data-testid="series-product-cta" onClick={() => onNavigate && onNavigate(page)} style={{ ...btn(true, false), alignSelf: 'flex-start' }}>{cta}</button>
    </div>
  );
}

export default function SeriesProductAccess({ seriesId, access, onSaved, onNavigate }) {
  const [products, setProducts] = useState(null); // null: loading
  const [status, setStatus] = useState('loading'); // loading | ready | not-seller | no-products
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
        const list = (Array.isArray(r?.data) ? r.data : (r?.data?.items || [])).filter((p) => p.productType === 'digital');
        setProducts(list);
        setStatus(list.length ? 'ready' : 'no-products');
      })
      .catch(() => { if (live) { setProducts([]); setStatus('not-seller'); } }); // the server refuses non-sellers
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

  if (status === 'loading') return null;

  if (status === 'not-seller') {
    return (
      <div data-testid="series-product-access">
        <Steps onNavigate={onNavigate} page="BecomeSeller" cta="Omba kuwa muuzaji" active={0}
          title="Uza kitabu chako kupitia mfululizo huu" steps={SELLER_STEPS} />
      </div>
    );
  }

  if (status === 'no-products') {
    return (
      <div data-testid="series-product-access">
        <Steps onNavigate={onNavigate} page="SellerProducts" cta="Ongeza kitabu" active={2}
          title="Unganisha kitabu chako" steps={SELLER_STEPS} />
      </div>
    );
  }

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
