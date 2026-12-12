/**
 * SaleControl.js — the seller's "Punguzo" panel (owner approved 2026-12-12) for one product or
 * service ad. Sets a sale price and an optional end date, or ends the sale now. The server holds
 * the rules (under 50% off, lower than the regular price, a future end) and its message is shown.
 */
import React, { useEffect, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#cfd9de';
const BLUE = '#1d4ed8';
const tzs = (n) => `TZS ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
const field = { height: 44, padding: '0 12px', borderRadius: 10, border: `1px solid ${LINE}`, fontSize: 16, fontFamily: 'inherit', color: INK, width: '100%', boxSizing: 'border-box' };
const btn = (bg, color = '#fff') => ({ height: 44, padding: '0 16px', borderRadius: 22, border: bg === '#fff' ? `1px solid ${LINE}` : 'none', background: bg, color, fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' });

export default function SaleControl({ open, kind, item, onClose, onChanged }) {
  const [salePrice, setSalePrice] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    if (!open) return;
    setSalePrice(item?.salePrice ? String(item.salePrice) : '');
    setEndsOn(item?.saleEndsAt ? String(item.saleEndsAt).slice(0, 10) : '');
    setError(''); setDone('');
  }, [open, item]);

  if (!open || !item) return null;
  const regular = Number(kind === 'service' ? item.price : item.basePrice) || 0;
  const url = kind === 'service' ? `/services/my/ads/${item.id}/sale` : `/products/${item.id}/sale`;

  const save = async () => {
    setError(''); setDone('');
    const body = { salePrice: Number(salePrice) };
    if (endsOn) body.saleEndsAt = new Date(`${endsOn}T23:59:59+03:00`).toISOString();
    setBusy(true);
    try {
      await api.put(url, body);
      setDone('Punguzo limehifadhiwa.');
      onChanged && onChanged();
    } catch (err) {
      setError(err?.response?.data?.message || 'Punguzo halikuhifadhiwa. Jaribu tena.');
    } finally { setBusy(false); }
  };

  const end = async () => {
    setError(''); setDone(''); setBusy(true);
    try {
      await api.delete(url);
      setSalePrice(''); setEndsOn('');
      setDone('Punguzo limemalizwa.');
      onChanged && onChanged();
    } catch (err) {
      setError(err?.response?.data?.message || 'Imeshindikana kumaliza punguzo.');
    } finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Punguzo" data-testid="sale-control" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(15,20,25,0.5)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 480, background: '#fff', borderRadius: '18px 18px 0 0', padding: 18, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: INK }}>Punguzo · {item.title || item.name}</div>
        <div style={{ fontSize: 14, color: MUTED }}>Bei ya kawaida: {tzs(regular)}. Punguzo lisizidi asilimia 50.</div>
        <label style={{ fontSize: 13, fontWeight: 700, color: MUTED }}>Bei ya punguzo (TZS)
          <input type="number" inputMode="numeric" min="1" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} style={{ ...field, marginTop: 6 }} />
        </label>
        <label style={{ fontSize: 13, fontWeight: 700, color: MUTED }}>Inaisha tarehe (hiari)
          <input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} style={{ ...field, marginTop: 6 }} />
        </label>
        {error && <div role="alert" style={{ color: '#b91c1c', fontSize: 14 }}>{error}</div>}
        {done && <div role="status" style={{ color: '#15803d', fontSize: 14 }}>{done}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={save} disabled={busy || !salePrice} style={btn(BLUE)}>Weka punguzo</button>
          {item.salePrice ? <button type="button" onClick={end} disabled={busy} style={btn('#fff', INK)}>Maliza punguzo</button> : null}
          <button type="button" onClick={onClose} style={btn('#fff', INK)}>Funga</button>
        </div>
      </div>
    </div>
  );
}
