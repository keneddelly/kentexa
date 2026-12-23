import React, { useCallback, useEffect, useState } from 'react';
import Sidebar from '../components/Sidebar';
import api from '../../api/api';

const INK = '#0f1419', MUTED = '#536471', LINE = '#e5e7eb';
const button = { border: 0, borderRadius: 9, padding: '10px 14px', background: INK, color: '#fff', fontWeight: 700, cursor: 'pointer' };

export default function SeriesEmailSubscribers({ activePage, onNavigate, onLogout }) {
  const [data, setData] = useState({ rows: [], total: 0, page: 1, limit: 50, counts: {} });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const r = await api.get('/series/admin/email-subscribers', { params: { search: search || undefined, status: status === 'all' ? undefined : status, page, limit: 50 } });
      setData(r.data || { rows: [], total: 0, page, limit: 50, counts: {} });
    } catch (e) {
      setError(e?.response?.data?.message || 'Imeshindikana kupakia Kentexa email subscribers.');
    } finally { setLoading(false); }
  }, [search, status, page]);

  useEffect(() => { refresh(); }, [refresh]);
  const counts = data.counts || {};
  const pages = Math.max(1, Math.ceil((Number(data.total) || 0) / 50));

  return <div style={{ display: 'flex', minHeight: '100vh', background: '#f8fafc' }}>
    <Sidebar activePage={activePage} onNavigate={onNavigate} onLogout={onLogout} />
    <main style={{ marginLeft: 250, flex: 1, minWidth: 0, padding: 28 }}>
      <h1 style={{ margin: '0 0 6px', fontSize: 24, color: INK }}>Kentexa email subscribers</h1>
      <p style={{ margin: '0 0 20px', color: MUTED }}>Watu waliojiunga kupokea taarifa za sehemu mpya za Mfululizo ndani ya Kentexa. Hii ni orodha tofauti na Bishoo legacy contacts.</p>
      {error && <div role="alert" style={{ background: '#fee2e2', color: '#991b1b', padding: 12, borderRadius: 9, marginBottom: 14 }}>{error}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10, marginBottom: 18 }}>
        {[['Jumla', counts.total], ['Active', counts.active], ['Waliojiondoa', counts.unsubscribed]].map(([label, value]) =>
          <div key={label} style={{ background: '#fff', border: '1px solid ' + LINE, borderRadius: 12, padding: 14 }}>
            <div style={{ fontSize: 23, fontWeight: 800, color: INK }}>{value ?? '—'}</div><div style={{ fontSize: 12, color: MUTED }}>{label}</div>
          </div>)}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Tafuta email au jina la mfululizo..." style={{ flex: '1 1 240px', minWidth: 0, padding: 11, border: '1px solid #cbd5e1', borderRadius: 9, fontSize: 14 }} />
        <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} style={{ padding: 10, border: '1px solid #cbd5e1', borderRadius: 9, background: '#fff' }}>
          <option value="all">Status zote</option><option value="active">Active</option><option value="unsubscribed">Waliojiondoa</option>
        </select>
        <button type="button" onClick={refresh} style={button}>Refresh</button>
      </div>
      <div style={{ background: '#fff', border: '1px solid ' + LINE, borderRadius: 12, overflowX: 'auto' }}>
        <table style={{ width: '100%', minWidth: 700, borderCollapse: 'collapse' }}>
          <thead><tr>{['Email', 'Mfululizo', 'Hali', 'Tarehe ya kujiunga'].map(x => <th key={x} style={{ textAlign: 'left', padding: 12, fontSize: 12, color: MUTED, borderBottom: '1px solid ' + LINE }}>{x}</th>)}</tr></thead>
          <tbody>
            {loading ? <tr><td colSpan="4" style={{ padding: 24, textAlign: 'center' }}>Inapakia...</td></tr>
              : data.rows?.length ? data.rows.map(row => <tr key={row.id}>
                <td style={{ padding: 12, borderBottom: '1px solid ' + LINE, fontSize: 13 }}>{row.email}</td>
                <td style={{ padding: 12, borderBottom: '1px solid ' + LINE, fontSize: 13 }}>{row.seriesTitle}</td>
                <td style={{ padding: 12, borderBottom: '1px solid ' + LINE, fontSize: 12, color: row.status === 'active' ? '#166534' : MUTED }}>{row.status}</td>
                <td style={{ padding: 12, borderBottom: '1px solid ' + LINE, fontSize: 12 }}>{row.createdAt ? new Date(row.createdAt).toLocaleString() : '—'}</td>
              </tr>) : <tr><td colSpan="4" style={{ padding: 24, textAlign: 'center', color: MUTED }}>Hakuna Kentexa email subscribers waliopatikana.</td></tr>}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 12, color: MUTED, fontSize: 13 }}>
        <span>{data.total || 0} subscribers · Ukurasa {page} / {pages}</span>
        <div style={{ display: 'flex', gap: 8 }}><button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)} style={{ ...button, opacity: page <= 1 ? .45 : 1 }}>Nyuma</button><button type="button" disabled={page >= pages} onClick={() => setPage(p => p + 1)} style={{ ...button, opacity: page >= pages ? .45 : 1 }}>Mbele</button></div>
      </div>
    </main>
  </div>;
}
