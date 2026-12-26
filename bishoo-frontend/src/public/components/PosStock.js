/**
 * PosStock.js — POS part 3 "Stoo" (owner approved 2026-11-03, design "KenteXa POS ya kisasa").
 *   Pokea mzigo   the supplier, the items (search or barcode) with quantity and cost price; stock
 *                 goes up and the cost price is kept; "Bado sijamlipa msambazaji" makes a supplier
 *                 debt (shown in Madeni).
 *   Hesabu stoo   type the real count; the difference is saved with a reason.
 *   Zinakaribia kuisha   items running low, with what sold in 7 days.
 * One stock for the till and the online shop (the server changes it through InventoryService).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';
const EDGE = '#cfd9de';
const BLUE = '#1d9bf0';
const RED = '#b42318';
const GREEN = '#05603a';
const tzs = (n) => `TZS ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
const digits = (v) => String(v ?? '').replace(/[^\d]/g, '');
const pill = (dark, disabled) => ({ height: 44, padding: '0 18px', borderRadius: 22, border: dark ? 'none' : `1px solid ${EDGE}`, background: dark ? INK : '#fff',
  color: dark ? '#fff' : INK, fontSize: 15, fontWeight: 700, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1, fontFamily: 'inherit' });
const input = { height: 44, padding: '0 12px', borderRadius: 8, border: `1px solid ${EDGE}`, fontSize: 16, fontFamily: 'inherit', color: INK, boxSizing: 'border-box', minWidth: 0, width: '100%' };

/** Search by name, SKU or barcode (a scanner types the code and presses Enter). */
export const findProducts = (products, q) => {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return [];
  return (products || []).filter((p) => String(p.name || '').toLowerCase().includes(s) || String(p.sku || '').toLowerCase() === s || String(p.barcode || '') === s).slice(0, 8);
};

export default function PosStock({ products = [], onClose, onStockChanged }) {
  const [tab, setTab] = useState('receive');
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  // Pokea mzigo
  const [supplier, setSupplier] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [lines, setLines] = useState([]);
  const [q, setQ] = useState('');
  const [unpaid, setUnpaid] = useState(false);
  // Hesabu stoo
  const [counts, setCounts] = useState({});
  const [reason, setReason] = useState('');
  const [cq, setCq] = useState('');
  const [locationOverview, setLocationOverview] = useState({ locations: [], configurations: [] });
  const [locationProductId, setLocationProductId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [reconciledProductId, setReconciledProductId] = useState(null);
  const [locationReceiveProductId, setLocationReceiveProductId] = useState('');
  const [locationReceiveQty, setLocationReceiveQty] = useState('');
  const [locationReceiveCost, setLocationReceiveCost] = useState('');
  const [locationSupplierId, setLocationSupplierId] = useState('');
  const [locationCountProductId, setLocationCountProductId] = useState('');
  const [locationCountValue, setLocationCountValue] = useState('');
  const [locationCountReason, setLocationCountReason] = useState('');
  const [transferProductId, setTransferProductId] = useState('');
  const [transferSourceId, setTransferSourceId] = useState('');
  const [transferDestinationId, setTransferDestinationId] = useState('');
  const [transferQuantity, setTransferQuantity] = useState('');

  const load = () => Promise.resolve(api.get('/sales/pos/stock')).then((r) => setInfo(r?.data || null)).catch(() => setInfo(null));
  const loadLocations = () => Promise.resolve(api.get('/sales/pos/stock/location/overview'))
    .then((r) => setLocationOverview(r?.data || { locations: [], configurations: [] }))
    .catch((e) => { setError(e?.response?.data?.message || 'Imeshindikana kupakia maeneo ya stoo.'); });
  const operationKey = () => {
    const cryptoApi = typeof window !== 'undefined' ? window.crypto : null;
    if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
    if (!cryptoApi?.getRandomValues) throw new Error('Simu hii haiwezi kutengeneza kitambulisho salama cha operesheni.');
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
  const pendingOperationKeys = useRef(new Map());
  const getOperationKey = (url, body) => {
    const storageKey = `kentexa.pos-stock.operation:${url}:${JSON.stringify(body)}`;
    let key = pendingOperationKeys.current.get(storageKey);
    if (!key) {
      try { key = typeof window !== 'undefined' ? window.sessionStorage?.getItem(storageKey) : null; } catch { key = null; }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(key || ''))) {
        key = operationKey();
        try { if (typeof window !== 'undefined') window.sessionStorage?.setItem(storageKey, key); } catch { /* storage may be unavailable */ }
      }
      pendingOperationKeys.current.set(storageKey, key);
    }
    return { key, storageKey };
  };
  const clearOperationKey = (storageKey) => {
    pendingOperationKeys.current.delete(storageKey);
    try { if (typeof window !== 'undefined') window.sessionStorage?.removeItem(storageKey); } catch { /* storage may be unavailable */ }
  };
  const selectedLocationProduct = products.find((p) => String(p.id) === String(locationProductId));
  const selectedLocationConfig = locationOverview.configurations.find((x) => String(x.productId) === String(locationProductId));
  const activeLocations = locationOverview.locations.filter((x) => x.status === 'active');
  const activeLocationProducts = locationOverview.configurations.filter((x) => x.status === 'active');
  const receiveLocationStock = async () => {
    if (!locationId || !locationReceiveProductId || !(Number(locationReceiveQty) > 0)) return;
    const saved = await runLocationAction('/sales/pos/stock/location/receive', {
      stockLocationId: Number(locationId), supplierId: locationSupplierId ? Number(locationSupplierId) : null, items: [{ productId: Number(locationReceiveProductId), qty: Number(locationReceiveQty), unitCost: Number(locationReceiveCost) || 0 }],
    }, 'Mzigo umepokelewa kwenye eneo lililochaguliwa.');
    if (saved) { setLocationReceiveQty(''); setLocationReceiveCost(''); }
  };
  const countLocationStock = async () => {
    if (!locationId || !locationCountProductId || locationCountValue === '' || locationCountReason.trim().length < 3) return;
    const saved = await runLocationAction('/sales/pos/stock/location/count', {
      stockLocationId: Number(locationId), reason: locationCountReason.trim(),
      items: [{ productId: Number(locationCountProductId), counted: Number(locationCountValue) }],
    }, 'Hesabu ya eneo imehifadhiwa.');
    if (saved) { setLocationCountValue(''); setLocationCountReason(''); }
  };
  const transferLocationStock = async () => {
    if (!transferProductId || !transferSourceId || !transferDestinationId || !(Number(transferQuantity) > 0)) return;
    const saved = await runLocationAction('/sales/pos/stock/location/transfer', {
      productId: Number(transferProductId), sourceLocationId: Number(transferSourceId),
      destinationLocationId: Number(transferDestinationId), quantity: Number(transferQuantity),
    }, 'Uhamisho wa bidhaa umekamilika.');
    if (saved) setTransferQuantity('');
  };
  const runLocationAction = async (url, body, success) => {
    setBusy(true); setError(''); setDone('');
    let storageKey = null;
    try {
      const operation = getOperationKey(url, body);
      storageKey = operation.storageKey;
      await api.post(url, { ...body, operationKey: operation.key });
      clearOperationKey(storageKey);
      if (url.endsWith('/reconcile')) setReconciledProductId(Number(body.productId));
      if (url.endsWith('/bootstrap')) setReconciledProductId(null);
      setDone(success);
      await loadLocations();
      await load();
      onStockChanged?.([]);
      return true;
    } catch (e) {
      setError(e?.response?.data?.message || e?.message || 'Imeshindikana. Jaribu tena.');
      return false;
    } finally { setBusy(false); }
  };
  useEffect(() => { load(); }, []);

  const hits = useMemo(() => findProducts(products, q), [products, q]);
  const addLine = (p) => {
    setLines((cur) => (cur.some((l) => l.productId === p.id) ? cur : [...cur, { productId: p.id, name: p.name, qty: '1', unitCost: p.costPrice ? String(Math.round(p.costPrice)) : '' }]));
    setQ('');
  };
  const total = lines.reduce((t, l) => t + (Number(digits(l.qty)) || 0) * (Number(digits(l.unitCost)) || 0), 0);

  const receive = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      const items = lines.map((l) => ({ productId: l.productId, qty: Number(digits(l.qty)), unitCost: Number(digits(l.unitCost)) || 0 }));
      const url = '/sales/pos/stock/receive';
      const body = { supplierName: supplier.trim() || undefined, supplierPhone: supplierPhone.trim() || undefined, items, unpaid };
      const { key, storageKey } = getOperationKey(url, body);
      await api.post(url, { ...body, operationKey: key });
      clearOperationKey(storageKey);
      onStockChanged?.(items.map((i) => ({ productId: i.productId, delta: i.qty })));
      setDone(`Mzigo umeongezwa kwenye stoo (${tzs(total)}).${unpaid ? ' Deni la msambazaji limewekwa kwenye Madeni.' : ''}`);
      setLines([]); setUnpaid(false); load();
    } catch (e) { setError(e?.response?.data?.message || 'Imeshindikana. Jaribu tena.'); } finally { setBusy(false); }
  };

  const countList = useMemo(() => {
    const s = cq.trim().toLowerCase();
    return (products || []).filter((p) => !s || String(p.name || '').toLowerCase().includes(s) || String(p.barcode || '') === s).slice(0, 60);
  }, [products, cq]);
  const changed = Object.entries(counts).filter(([id, v]) => v !== '' && Number(v) !== Number(products.find((p) => String(p.id) === id)?.stock));
  const saveCount = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      const items = changed.map(([id, v]) => ({ productId: Number(id), counted: Number(v) }));
      const r = await api.post('/sales/pos/stock/count', { items, reason: reason.trim() });
      onStockChanged?.(items.map((i) => ({ productId: i.productId, stock: i.counted })));
      setDone(`Stoo imesahihishwa: bidhaa ${r?.data?.changed ?? items.length}.`);
      setCounts({}); setReason(''); load();
    } catch (e) { setError(e?.response?.data?.message || 'Imeshindikana. Jaribu tena.'); } finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-label="Stoo" data-testid="pos-stock"
      style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(15,20,25,0.4)', display: 'flex', justifyContent: 'flex-end' }}>
      <div style={{ width: '100%', maxWidth: 560, height: '100%', overflowY: 'auto', background: '#fff', color: INK, boxSizing: 'border-box',
        padding: '16px 16px 32px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>Stoo</h2>
          <button type="button" onClick={onClose} style={pill(false)}>Funga</button>
        </div>
        {info && !info.ready && <p style={{ margin: 0, color: MUTED }}>Stoo bado haijawashwa.</p>}
        <nav role="tablist" aria-label="Aina za usimamizi wa stoo" style={{ display: 'flex', overflowX: 'auto', flexShrink: 0, borderBottom: `1px solid ${LINE}` }}>
          {[['receive', 'Pokea mzigo'], ['count', 'Hesabu stoo'], ['locations', 'Maeneo'], ['location-receive', 'Pokea eneo'], ['location-count', 'Hesabu eneo'], ['transfer', 'Hamisha'], ['low', `Zinakaribia kuisha${info?.low?.length ? ` ${info.low.length}` : ''}`]].map(([k, l]) => {
            const on = tab === k;
            return (
              <button key={k} type="button" role="tab" aria-selected={on} onClick={() => { setTab(k); setError(''); setDone(''); if (['locations', 'location-receive', 'location-count', 'transfer'].includes(k)) loadLocations(); }}
                style={{ flex: '0 0 auto', minWidth: 82, padding: '10px 8px 0', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', flexDirection: 'column',
                  alignItems: 'center', fontSize: 14, fontWeight: on ? 800 : 600, color: on ? INK : MUTED }}>
                {l}<span style={{ marginTop: 10, height: 4, width: 40, borderRadius: 2, background: on ? BLUE : 'transparent' }} />
              </button>
            );
          })}
        </nav>
        {error && <p role="alert" style={{ margin: 0, color: RED, fontSize: 14 }}>{error}</p>}
        {done && <p role="status" style={{ margin: 0, color: GREEN, fontSize: 14, fontWeight: 700 }}>{done}</p>}

        {tab === 'receive' && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input aria-label="Msambazaji" list="pos-suppliers" placeholder="Msambazaji (mf. Bakhresa)" value={supplier} onChange={(e) => setSupplier(e.target.value)} style={input} />
            <datalist id="pos-suppliers">{(info?.suppliers || []).map((s) => <option key={s.id} value={s.name} />)}</datalist>
            <input aria-label="Simu ya msambazaji" inputMode="tel" placeholder="Simu ya msambazaji (si lazima)" value={supplierPhone} onChange={(e) => setSupplierPhone(e.target.value)} style={input} />
            <input aria-label="Tafuta bidhaa" data-testid="stock-search" placeholder="+ Piga barcode au tafuta bidhaa" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) { e.preventDefault(); addLine(hits[0]); } }} style={input} />
            {hits.length > 0 && (
              <div style={{ border: `1px solid ${LINE}`, borderRadius: 12 }}>
                {hits.map((p) => (
                  <button key={p.id} type="button" data-testid={`stock-hit-${p.id}`} onClick={() => addLine(p)}
                    style={{ display: 'flex', justifyContent: 'space-between', width: '100%', padding: '10px 12px', border: 'none', borderBottom: `1px solid ${LINE}`, background: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 15, color: INK }}>
                    <span>{p.name}</span><span style={{ color: MUTED }}>Ipo {p.stock}</span>
                  </button>
                ))}
              </div>
            )}
            {lines.map((l, i) => (
              <div key={l.productId} data-testid={`stock-line-${l.productId}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr) minmax(0,1.3fr) auto', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span>
                <input aria-label={`Idadi ya ${l.name}`} inputMode="numeric" value={l.qty} onChange={(e) => setLines((cur) => cur.map((x, j) => (j === i ? { ...x, qty: digits(e.target.value) } : x)))} style={input} />
                <input aria-label={`Bei ya kununua ${l.name}`} inputMode="numeric" placeholder="Bei ya kununua" value={l.unitCost ? Number(l.unitCost).toLocaleString('en-US') : ''}
                  onChange={(e) => setLines((cur) => cur.map((x, j) => (j === i ? { ...x, unitCost: digits(e.target.value) } : x)))} style={input} />
                <button type="button" aria-label={`Ondoa ${l.name}`} onClick={() => setLines((cur) => cur.filter((_, j) => j !== i))} style={{ ...pill(false), height: 36, padding: '0 12px' }}>×</button>
              </div>
            ))}
            {lines.length > 0 && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 800, borderTop: `1px solid ${LINE}`, paddingTop: 10 }}>
                  <span>Jumla ya mzigo</span><span data-testid="stock-total">{tzs(total)}</span>
                </div>
                <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 15 }}>
                  <input type="checkbox" checked={unpaid} disabled={!supplier.trim()} onChange={(e) => setUnpaid(e.target.checked)} />
                  Bado sijamlipa msambazaji (deni langu)
                </label>
                <button type="button" data-testid="stock-receive" onClick={receive} disabled={busy || lines.some((l) => !(Number(l.qty) > 0))} style={pill(true, busy)}>Ongeza kwenye stoo</button>
              </>
            )}
          </section>
        )}

        {tab === 'count' && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input aria-label="Tafuta bidhaa ya kuhesabu" placeholder="Tafuta bidhaa" value={cq} onChange={(e) => setCq(e.target.value)} style={input} />
            {countList.map((p) => (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: `1px solid ${LINE}` }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 15 }}>{p.name}<span style={{ color: MUTED }}> · imeandikwa {p.stock}</span></span>
                <input aria-label={`Umehesabu ${p.name}`} inputMode="numeric" placeholder="Umehesabu" value={counts[p.id] ?? ''}
                  onChange={(e) => setCounts((c) => ({ ...c, [p.id]: digits(e.target.value) }))} style={{ ...input, width: 110 }} />
              </div>
            ))}
            {changed.length > 0 && (
              <>
                <input aria-label="Sababu ya tofauti" placeholder="Sababu ya tofauti (mf. zimeharibika, hesabu ya mwezi)" value={reason} onChange={(e) => setReason(e.target.value)} style={input} />
                <button type="button" data-testid="stock-count-save" onClick={saveCount} disabled={busy} style={pill(true, busy)}>Hifadhi hesabu ({changed.length})</button>
              </>
            )}
          </section>
        )}

        {tab === 'locations' && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, color: MUTED, fontSize: 14 }}>
              Andaa bidhaa kwa ufuatiliaji wa stoo kwa kila eneo. Bidhaa haitahamia kwenye mfumo mpya wa stoo mpaka uhakiki na uwashe mwenyewe.
            </p>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>
              Bidhaa
              <select aria-label="Bidhaa ya eneo la stoo" value={locationProductId} onChange={(e) => setLocationProductId(e.target.value)} style={input}>
                <option value="">Chagua bidhaa</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name} · Ipo {p.stock}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>
              Eneo la stoo
              <select aria-label="Eneo la stoo" value={locationId} onChange={(e) => setLocationId(e.target.value)} style={input}>
                <option value="">Chagua eneo</option>
                {activeLocations.map((l) => <option key={l.id} value={l.id}>{l.outletName} · {l.name} ({l.code})</option>)}
              </select>
            </label>
            {selectedLocationConfig && (
              <div style={{ border: `1px solid ${EDGE}`, borderRadius: 10, padding: 12, display: 'grid', gap: 6 }}>
                <b>Hali ya bidhaa: {selectedLocationConfig.status === 'active' ? 'Imewezeshwa' : 'Imeandaliwa'}</b>
                <span style={{ color: MUTED, fontSize: 14 }}>Jumla ya bidhaa: {selectedLocationConfig.productStock}</span>
                {(selectedLocationConfig.balances || []).map((b) => {
                  const loc = locationOverview.locations.find((x) => x.id === b.stockLocationId);
                  return <span key={b.stockLocationId} style={{ fontSize: 14 }}>{loc?.name || `Eneo #${b.stockLocationId}`}: {b.quantity}</span>;
                })}
                {selectedLocationConfig.onlineFulfilmentLocationId && <span style={{ fontSize: 14 }}>Eneo la oda za mtandaoni: #{selectedLocationConfig.onlineFulfilmentLocationId}</span>}
              </div>
            )}
            {!locationOverview.locations.length && <p style={{ margin: 0, color: MUTED }}>Hakuna eneo la stoo lililowekwa kwenye biashara hii. Tengeneza eneo kwanza kwenye mipangilio ya biashara.</p>}
            {selectedLocationProduct && !selectedLocationConfig && (
              <button type="button" disabled={busy || !locationId} onClick={() => {
                try { runLocationAction('/sales/pos/stock/location/bootstrap', {
                  productId: Number(locationProductId), stockLocationId: Number(locationId),
                }, 'Bidhaa imeandaliwa kwa ufuatiliaji wa maeneo.'); }
                catch (e) { setError(e.message); }
              }} style={pill(true, busy || !locationId)}>Andaa bidhaa</button>
            )}
            {selectedLocationConfig?.status === 'prepared' && (
              <>
                <button type="button" disabled={busy} onClick={() => {
                  try { runLocationAction('/sales/pos/stock/location/reconcile', {
                    productId: Number(locationProductId),
                  }, 'Uhakiki wa stoo umerekodiwa.'); }
                  catch (e) { setError(e.message); }
                }} style={pill(false, busy)}>Hakikisha uwiano wa stoo</button>
                <button type="button" disabled={busy || !locationId} onClick={() => runLocationAction(
                  '/sales/pos/stock/location/online-fulfilment',
                  { productId: Number(locationProductId), stockLocationId: Number(locationId) },
                  'Eneo la kutimiza oda za mtandaoni limehifadhiwa.',
                )} style={pill(false, busy || !locationId)}>Weka eneo la oda za mtandaoni</button>
                <button type="button" disabled={busy || !selectedLocationConfig.onlineFulfilmentLocationId || reconciledProductId !== Number(locationProductId)} onClick={() => {
                  try { runLocationAction('/sales/pos/stock/location/activate', {
                    productId: Number(locationProductId),
                  }, 'Bidhaa imewashwa kwenye ufuatiliaji wa stoo kwa maeneo.'); }
                  catch (e) { setError(e.message); }
                }} style={pill(true, busy || !selectedLocationConfig.onlineFulfilmentLocationId || reconciledProductId !== Number(locationProductId))}>Washa ufuatiliaji wa maeneo</button>
              </>
            )}
          </section>
        )}

        {tab === 'location-receive' && (
          <section style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, color: MUTED, fontSize: 14 }}>Pokea bidhaa kwenye eneo maalum. Hii inapatikana kwa bidhaa ambazo tayari zimewashwa kwenye mfumo wa stoo kwa maeneo.</p>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>Eneo la kupokea
              <select aria-label="Eneo la kupokea mzigo" value={locationId} onChange={(e) => setLocationId(e.target.value)} style={input}>
                <option value="">Chagua eneo</option>{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.outletName} · {l.name}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>Bidhaa iliyowashwa
              <select aria-label="Bidhaa ya kupokea eneo" value={locationReceiveProductId} onChange={(e) => setLocationReceiveProductId(e.target.value)} style={input}>
                <option value="">Chagua bidhaa</option>{activeLocationProducts.map((p) => <option key={p.productId} value={p.productId}>{p.productName}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>Msambazaji
              <select aria-label="Msambazaji wa eneo" value={locationSupplierId} onChange={(e) => setLocationSupplierId(e.target.value)} style={input}>
                <option value="">Hakuna / lipa moja kwa moja</option>{(info?.suppliers || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <input aria-label="Idadi ya kupokea eneo" inputMode="numeric" placeholder="Idadi iliyopokelewa" value={locationReceiveQty} onChange={(e) => setLocationReceiveQty(digits(e.target.value))} style={input} />
            <input aria-label="Gharama ya kipande eneo" inputMode="numeric" placeholder="Gharama ya kipande (TZS)" value={locationReceiveCost} onChange={(e) => setLocationReceiveCost(digits(e.target.value))} style={input} />
            <button type="button" disabled={busy || !locationId || !locationReceiveProductId || !(Number(locationReceiveQty) > 0)} onClick={receiveLocationStock} style={pill(true, busy || !locationId || !locationReceiveProductId || !(Number(locationReceiveQty) > 0))}>Hifadhi mapokezi ya eneo</button>
          </section>
        )}

        {tab === 'location-count' && (
          <section style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, color: MUTED, fontSize: 14 }}>Hesabu bidhaa iliyowashwa katika eneo moja. Mfumo utarekebisha jumla ya bidhaa kwa tofauti halisi.</p>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>Eneo
              <select aria-label="Eneo la kuhesabu" value={locationId} onChange={(e) => setLocationId(e.target.value)} style={input}>
                <option value="">Chagua eneo</option>{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.outletName} · {l.name}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>Bidhaa iliyowashwa
              <select aria-label="Bidhaa ya kuhesabu eneo" value={locationCountProductId} onChange={(e) => setLocationCountProductId(e.target.value)} style={input}>
                <option value="">Chagua bidhaa</option>{activeLocationProducts.map((p) => <option key={p.productId} value={p.productId}>{p.productName}</option>)}
              </select>
            </label>
            <input aria-label="Idadi iliyohesabiwa eneo" inputMode="numeric" placeholder="Idadi halisi uliyohesabu" value={locationCountValue} onChange={(e) => setLocationCountValue(digits(e.target.value))} style={input} />
            <input aria-label="Sababu ya hesabu ya eneo" placeholder="Sababu (angalau herufi 3)" value={locationCountReason} onChange={(e) => setLocationCountReason(e.target.value)} style={input} />
            <button type="button" disabled={busy || !locationId || !locationCountProductId || locationCountValue === '' || locationCountReason.trim().length < 3} onClick={countLocationStock} style={pill(true, busy || !locationId || !locationCountProductId || locationCountValue === '' || locationCountReason.trim().length < 3)}>Hifadhi hesabu ya eneo</button>
          </section>
        )}

        {tab === 'transfer' && (
          <section style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, color: MUTED, fontSize: 14 }}>Hamisha bidhaa kati ya maeneo mawili hai. Jumla ya bidhaa haibadiliki; mfumo huhifadhi rekodi za pande zote mbili.</p>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>Bidhaa iliyowashwa
              <select aria-label="Bidhaa ya kuhamisha" value={transferProductId} onChange={(e) => setTransferProductId(e.target.value)} style={input}>
                <option value="">Chagua bidhaa</option>{activeLocationProducts.map((p) => <option key={p.productId} value={p.productId}>{p.productName}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>Kutoka
              <select aria-label="Eneo chanzo" value={transferSourceId} onChange={(e) => setTransferSourceId(e.target.value)} style={input}>
                <option value="">Chagua eneo chanzo</option>{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.outletName} · {l.name}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 700 }}>Kwenda
              <select aria-label="Eneo lengwa" value={transferDestinationId} onChange={(e) => setTransferDestinationId(e.target.value)} style={input}>
                <option value="">Chagua eneo lengwa</option>{activeLocations.filter((l) => String(l.id) !== String(transferSourceId)).map((l) => <option key={l.id} value={l.id}>{l.outletName} · {l.name}</option>)}
              </select>
            </label>
            <input aria-label="Idadi ya kuhamisha" inputMode="numeric" placeholder="Idadi ya kuhamisha" value={transferQuantity} onChange={(e) => setTransferQuantity(digits(e.target.value))} style={input} />
            <button type="button" disabled={busy || !transferProductId || !transferSourceId || !transferDestinationId || !(Number(transferQuantity) > 0)} onClick={transferLocationStock} style={pill(true, busy || !transferProductId || !transferSourceId || !transferDestinationId || !(Number(transferQuantity) > 0))}>Thibitisha uhamisho</button>
          </section>
        )}

        {tab === 'low' && (
          <section style={{ display: 'flex', flexDirection: 'column' }}>
            {!info?.low?.length ? <p style={{ margin: 0, color: MUTED }}>Hakuna bidhaa inayokaribia kuisha.</p> : info.low.map((p) => (
              <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '10px 0', borderBottom: `1px solid ${LINE}`, fontSize: 15 }}>
                <span>{p.name}<span style={{ color: MUTED }}> · zimeuzwa {p.sold7} wiki hii</span></span>
                <b style={{ color: p.stock === 0 ? RED : INK }}>Zimebaki {p.stock}</b>
              </div>
            ))}
          </section>
        )}
        <p style={{ margin: 0, fontSize: 13, color: MUTED }}>Stoo ni moja kwa duka na KenteXa: bidhaa ikiuzwa mtandaoni au kaunta, idadi inapungua mahali pamoja.</p>
      </div>
    </div>
  );
}
