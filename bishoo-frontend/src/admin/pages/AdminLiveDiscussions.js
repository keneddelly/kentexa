import React, { useEffect, useState } from 'react';
import Sidebar from '../components/Sidebar';
import api from '../../api/api';

// Admin: Live Discussions. Create a discussion on an existing published post, move its status,
// lock or unlock it, and approve or revoke creators who may go live (verified creators with
// 500 followers qualify on their own; approval is for the rest).
const INK = '#0f1419';
const MUTED = '#536471';
const BLUE = '#1d4ed8';
const STATUSES = ['upcoming', 'active', 'ended', 'archived'];
const NEXT = { upcoming: ['active', 'Anza'], active: ['ended', 'Maliza'], ended: ['archived', 'Hifadhi'] };
const btn = { border: `1px solid ${BLUE}`, background: '#fff', color: BLUE, borderRadius: 999, padding: '6px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
const field = { width: '100%', boxSizing: 'border-box', border: '1px solid #cfd9de', borderRadius: 10, padding: '9px 11px', fontSize: 14, fontFamily: 'inherit' };
const card = { background: '#fff', border: '1px solid #e1e8ed', borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 };

function DiscussionList({ categories }) {
  const [status, setStatus] = useState('active');
  const [rows, setRows] = useState([]);
  const [msg, setMsg] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => api.get('/live-discussions', { params: { status, limit: 50 } }))
      .then((r) => { if (alive) setRows(Array.isArray(r?.data) ? r.data : []); })
      .catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [status, version]);

  const act = async (fn) => {
    setMsg('');
    try { await fn(); setVersion((v) => v + 1); } catch (e) { setMsg(e?.response?.data?.message || 'Imeshindikana. Jaribu tena.'); }
  };

  return (
    <section style={card}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 16, color: INK }}>Mijadala</b>
        <select data-testid="admin-live-status" value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...field, width: 'auto' }}>
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {msg && <span role="alert" style={{ fontSize: 13, color: '#dc2626' }}>{msg}</span>}
      {rows.length === 0 && <span style={{ fontSize: 14, color: MUTED }}>Hakuna mijadala kwenye hali hii.</span>}
      {rows.map((d) => {
        const cat = categories.find((c) => c.slug === d.categorySlug);
        return (
          <div key={d.id} data-testid={`admin-live-row-${d.id}`} style={{ borderTop: '1px solid #eff3f4', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 15, fontWeight: 700, color: INK }}>{d.title}</span>
            <span style={{ fontSize: 12, color: MUTED }}>
              {cat ? cat.labelSw : d.categorySlug} · {d.status}{d.isLocked ? ' · imefungwa' : ''} · chapisho #{d.postId}
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {NEXT[d.status] && (
                <button type="button" data-testid={`admin-live-next-${d.id}`} style={btn}
                  onClick={() => act(() => api.patch(`/live-discussions/${d.id}/status`, { status: NEXT[d.status][0] }))}>
                  {NEXT[d.status][1]}
                </button>
              )}
              <button type="button" data-testid={`admin-live-lock-${d.id}`} style={btn}
                onClick={() => act(() => api.patch(`/live-discussions/${d.id}/lock`, { locked: !d.isLocked }))}>
                {d.isLocked ? 'Fungua' : 'Funga'}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

function NewDiscussion({ categories, onCreated }) {
  const [postId, setPostId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!category && categories[0]) setCategory(categories[0].slug); }, [categories, category]);

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      await api.post('/live-discussions', { postId: Number(postId), title, description: description || null, categorySlug: category });
      setPostId(''); setTitle(''); setDescription(''); setMsg('Mjadala imehifadhiwa.'); onCreated && onCreated();
    } catch (e) { setMsg(e?.response?.data?.message || 'Imeshindikana. Angalia namba ya chapisho.'); }
    finally { setBusy(false); }
  };

  return (
    <section style={card}>
      <b style={{ fontSize: 16, color: INK }}>Anzisha mjadala mpya</b>
      <span style={{ fontSize: 13, color: MUTED }}>Weka namba ya chapisho lililochapishwa. Mjadala utaunganishwa nalo.</span>
      <input data-testid="admin-live-postid" type="number" min="1" value={postId} onChange={(e) => setPostId(e.target.value)} placeholder="Namba ya chapisho" style={field} />
      <input data-testid="admin-live-title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="Kichwa cha mjadala" style={field} />
      <textarea value={description} maxLength={2000} rows={3} onChange={(e) => setDescription(e.target.value)} placeholder="Maelezo (hiari)" style={{ ...field, resize: 'vertical' }} />
      <select value={category} onChange={(e) => setCategory(e.target.value)} style={field}>
        {categories.map((c) => <option key={c.slug} value={c.slug}>{c.labelSw}</option>)}
      </select>
      {msg && <span role="status" style={{ fontSize: 13, color: MUTED }}>{msg}</span>}
      <button type="button" data-testid="admin-live-create" onClick={save} disabled={busy || !postId || title.trim().length < 3 || !category}
        style={{ ...btn, background: BLUE, color: '#fff', padding: '10px 16px', opacity: busy ? 0.6 : 1 }}>
        Hifadhi mjadala
      </button>
    </section>
  );
}

function CreatorApprovals() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [picked, setPicked] = useState(null);
  const [msg, setMsg] = useState('');
  const [searchState, setSearchState] = useState('idle'); // idle | loading | done | error
  const [saving, setSaving] = useState(false);

  // Search real accounts by name or phone; the approval is saved against the chosen account's id.
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); setSearchState('idle'); return undefined; }
    let live = true;
    setSearchState('loading');
    const id = setTimeout(async () => {
      try {
        const r = await api.get('/live-discussions/creators/search', { params: { q: q.trim() } });
        if (live) { setResults(Array.isArray(r?.data) ? r.data : []); setSearchState('done'); }
      } catch {
        if (live) { setResults([]); setSearchState('error'); }
      }
    }, 300);
    return () => { live = false; clearTimeout(id); };
  }, [q]);

  const change = async (approve) => {
    if (!picked || saving) return;
    setMsg('');
    setSaving(true);
    try {
      const url = `/live-discussions/creators/${Number(picked.id)}/approve`;
      if (approve) await api.post(url); else await api.delete(url);
      setMsg(approve ? 'Mtayarishaji ameidhinishwa.' : 'Idhini imeondolewa.');
    } catch (e) {
      setMsg(e?.response?.data?.message || 'Imeshindikana. Jaribu tena.');
    } finally { setSaving(false); }
  };

  return (
    <section style={card}>
      <b style={{ fontSize: 16, color: INK }}>Idhini ya kuanzisha mijadala</b>
      <span style={{ fontSize: 13, color: MUTED }}>Mtayarishaji aliyethibitishwa na wafuasi 500 anaruhusiwa. Wengine waidhinishwe hapa. Tafuta kwa jina au namba ya simu, kisha uchague akaunti.</span>
      <input data-testid="admin-live-search" value={q} onChange={(e) => { setQ(e.target.value); setPicked(null); }} placeholder="Jina au namba ya simu" style={field} />
      {results.map((u) => (
        <button key={u.id} type="button" data-testid={`admin-live-pick-${u.id}`} onClick={() => { setPicked(u); setResults([]); setMsg(''); }}
          style={{ ...btn, textAlign: 'left', borderRadius: 10, border: '1px solid #e1e8ed', color: INK }}>
          {u.name || 'Bila jina'} · {u.phone || '—'}
        </button>
      ))}
      {searchState === 'loading' && <span data-testid="admin-live-searching" style={{ fontSize: 13, color: MUTED }}>Inatafuta…</span>}
      {searchState === 'done' && results.length === 0 && <span data-testid="admin-live-noresults" style={{ fontSize: 13, color: MUTED }}>Hakuna akaunti inayolingana.</span>}
      {searchState === 'error' && <span data-testid="admin-live-searcherr" role="status" style={{ fontSize: 13, color: '#b91c1c' }}>Utafutaji umeshindikana. Jaribu tena au angalia muunganisho.</span>}
      {picked && (
        <span data-testid="admin-live-picked" style={{ fontSize: 14, color: INK }}>
          Umechagua: <b>{picked.name || 'Bila jina'}</b> · {picked.phone || '—'}
        </span>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" data-testid="admin-live-approve" onClick={() => change(true)} disabled={!picked || saving} style={{ ...btn, opacity: saving ? 0.6 : 1 }}>Idhinisha</button>
        <button type="button" data-testid="admin-live-revoke" onClick={() => change(false)} disabled={!picked || saving} style={{ ...btn, opacity: saving ? 0.6 : 1 }}>Ondoa idhini</button>
      </div>
      {saving && <span data-testid="admin-live-saving" role="status" style={{ fontSize: 13, color: MUTED }}>Inatuma…</span>}
      {!saving && msg && <span data-testid="admin-live-result" role="status" style={{ fontSize: 14, fontWeight: 700, color: INK }}>{msg}</span>}
    </section>
  );
}

export default function AdminLiveDiscussions({ activePage, onNavigate, onLogout }) {
  const [categories, setCategories] = useState([]);
  useEffect(() => {
    Promise.resolve().then(() => api.get('/live-discussions/categories'))
      .then((r) => setCategories(Array.isArray(r?.data) ? r.data.map((c) => ({ ...c, labelSw: c.labelSw || c.slug })) : []))
      .catch(() => setCategories([]));
  }, []);
  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#f7f9f9' }}>
      <Sidebar activePage={activePage} onNavigate={onNavigate} onLogout={onLogout} />
      <main style={{ marginLeft: 250, flex: 1, padding: 32, paddingBottom: 140, maxWidth: 900, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: INK }}>Mijadala ya Moja kwa Moja</h1>
        <DiscussionList categories={categories} />
        <NewDiscussion categories={categories} />
        <CreatorApprovals />
      </main>
    </div>
  );
}
