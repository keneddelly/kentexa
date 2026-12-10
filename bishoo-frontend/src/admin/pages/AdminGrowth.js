import React, { useCallback, useEffect, useState } from 'react';
import Sidebar from '../components/Sidebar';
import api from '../../api/api';

/**
 * Admin: Kentexa Growth (issue #510, phase 1). Prospects, scoring, drafts, the approval queue and the
 * do-not-contact list. Nothing is sent by the system: a person sends each approved message by hand and
 * marks it sent here. Only Kentexa's own accounts are used; no contact details are stored in phase 1.
 */
const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';
const card = { background: '#fff', border: `1px solid ${LINE}`, borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 };
const input = { width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 10, border: '1px solid #cfd9de', fontSize: 14, fontFamily: 'inherit' };
const btn = (dark, busy) => ({ height: 38, padding: '0 16px', borderRadius: 19, border: dark ? 'none' : '1px solid #cfd9de', background: dark ? INK : '#fff',
  color: dark ? '#fff' : INK, fontWeight: 700, fontSize: 14, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1, fontFamily: 'inherit' });
const Label = ({ children }) => <span style={{ fontSize: 13, fontWeight: 700, color: MUTED }}>{children}</span>;

const PLATFORMS = ['instagram', 'facebook', 'tiktok', 'google', 'linkedin', 'whatsapp', 'website', 'other'];
const ACTIONS = [['comment', 'Maoni'], ['direct_message', 'Ujumbe wa moja kwa moja'], ['email', 'Barua pepe'], ['proposal', 'Pendekezo']];
const DIMENSIONS = [
  ['active_business', 'Biashara hai', 20], ['product_fit', 'Inafaa Kentexa', 20], ['online_presence', 'Uwepo mtandaoni', 15],
  ['discovery_opportunity', 'Fursa ya wateja', 15], ['seller_potential', 'Uwezo wa kuuza', 15],
  ['contact_channel', 'Njia ya mawasiliano ya umma', 10], ['partnership_potential', 'Ushirikiano', 5],
];
const err = (e, fallback = 'Imeshindikana') => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(', ') : (m || fallback);
};

function LeadCard({ lead, features, kbApproved, onChanged, setMsg }) {
  const [open, setOpen] = useState(false);
  const [dims, setDims] = useState({});
  const [draft, setDraft] = useState({ language: 'sw', featureKey: features[0]?.key || '', action: 'comment', body: '' });
  const [busy, setBusy] = useState(false);

  const run = async (fn, ok) => {
    setBusy(true); setMsg('');
    try { await fn(); setMsg(ok || ''); onChanged(); } catch (e) { setMsg(err(e)); } finally { setBusy(false); }
  };
  const saveScore = () => run(() => api.post(`/growth/leads/${lead.id}/score`, {
    dimensions: Object.fromEntries(Object.entries(dims).filter(([, v]) => v && Number(v.points) > 0)
      .map(([k, v]) => [k, { points: Number(v.points), evidence: v.evidence || '' }])),
  }), 'Alama zimehifadhiwa');
  const makeDraft = () => run(async () => {
    await api.post(`/growth/leads/${lead.id}/drafts`, draft);
    setDraft({ ...draft, body: '' });
  }, 'Rasimu imeundwa');

  return (
    <div style={card} data-testid={`lead-${lead.id}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 15 }}>{lead.name}</b>
        <span style={{ fontSize: 13, color: MUTED }}>{lead.platform} · {lead.status}{lead.score != null ? ` · alama ${lead.score}` : ''}</span>
      </div>
      <a href={lead.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: '#1d4ed8', wordBreak: 'break-all' }}>{lead.sourceUrl}</a>
      <button type="button" onClick={() => setOpen(!open)} style={{ ...btn(false), alignSelf: 'flex-start' }}>{open ? 'Funga' : 'Fungua'}</button>

      {open && (
        <>
          <Label>Alama (kila pointi inahitaji ushahidi)</Label>
          {DIMENSIONS.map(([key, label, max]) => (
            <div key={key} style={{ display: 'grid', gridTemplateColumns: '1fr 70px', gap: 8 }}>
              <input aria-label={`${label} pointi`} placeholder={`${label} (0–${max})`} type="number" min="0" max={max}
                value={dims[key]?.points ?? ''} onChange={(e) => setDims({ ...dims, [key]: { ...dims[key], points: e.target.value } })} style={input} />
              <input aria-label={`${label} ushahidi`} placeholder="Ushahidi" value={dims[key]?.evidence ?? ''}
                onChange={(e) => setDims({ ...dims, [key]: { ...dims[key], evidence: e.target.value } })} style={{ ...input, gridColumn: '1 / -1' }} />
            </div>
          ))}
          <button type="button" disabled={busy} onClick={saveScore} style={btn(false, busy)}>Hifadhi alama</button>

          <Label>Rasimu mpya</Label>
          {!kbApproved && <span role="status" style={{ fontSize: 13, color: '#92400e' }}>Msingi wa maarifa wa Kentexa bado haujaidhinishwa. Rasimu hazitengenezwi.</span>}
          <select aria-label="Lugha" value={draft.language} onChange={(e) => setDraft({ ...draft, language: e.target.value })} style={input}>
            <option value="sw">Kiswahili</option><option value="en">English</option>
          </select>
          <select aria-label="Kipengele" value={draft.featureKey} onChange={(e) => setDraft({ ...draft, featureKey: e.target.value })} style={input}>
            {features.map((f) => <option key={f.key} value={f.key}>{f.title}</option>)}
          </select>
          <select aria-label="Aina ya kitendo" value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })} style={input}>
            {ACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <textarea aria-label="Ujumbe" rows={4} maxLength={2000} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            placeholder="Andika ujumbe. Taja kwamba unawakilisha Kentexa." style={{ ...input, resize: 'vertical' }} />
          <button type="button" disabled={busy || !kbApproved || draft.body.trim().length < 10} onClick={makeDraft} style={btn(false, busy)}>Tengeneza rasimu</button>
        </>
      )}
    </div>
  );
}

export default function AdminGrowth({ activePage, onNavigate, onLogout }) {
  const [tab, setTab] = useState('leads');
  const [leads, setLeads] = useState([]);
  const [queue, setQueue] = useState([]);
  const [dnc, setDnc] = useState([]);
  const [kb, setKb] = useState({ approved: false, features: [] });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [newLead, setNewLead] = useState({ name: '', platform: 'instagram', sourceUrl: '', category: '', location: '' });
  const [newDnc, setNewDnc] = useState({ platform: 'instagram', recipient: '', reason: '' });

  const loadLeads = useCallback(() => api.get('/growth/leads').then((r) => setLeads(Array.isArray(r.data) ? r.data : [])).catch((e) => setMsg(err(e))), []);
  const loadQueue = useCallback(() => Promise.all([
    api.get('/growth/drafts', { params: { status: 'pending_approval' } }),
    api.get('/growth/drafts', { params: { status: 'approved' } }),
  ]).then(([p, a]) => setQueue([...(Array.isArray(p.data) ? p.data : []), ...(Array.isArray(a.data) ? a.data : []).filter((d) => !d.sentByHand)]))
    .catch((e) => setMsg(err(e))), []);
  const loadDnc = useCallback(() => api.get('/growth/dnc').then((r) => setDnc(Array.isArray(r.data) ? r.data : [])).catch((e) => setMsg(err(e))), []);

  useEffect(() => {
    api.get('/growth/knowledge').then((r) => setKb(r.data || { approved: false, features: [] })).catch(() => {});
  }, []);
  useEffect(() => {
    if (tab === 'leads') loadLeads();
    if (tab === 'queue') loadQueue();
    if (tab === 'dnc') loadDnc();
  }, [tab, loadLeads, loadQueue, loadDnc]);

  const act = async (fn, ok) => {
    setBusy(true); setMsg('');
    try { await fn(); setMsg(ok || ''); loadQueue(); } catch (e) { setMsg(err(e)); } finally { setBusy(false); }
  };
  const addLead = async () => {
    setBusy(true); setMsg('');
    try { await api.post('/growth/leads', newLead); setNewLead({ ...newLead, name: '', sourceUrl: '', category: '', location: '' }); setMsg('Mtarajiwa ameongezwa'); loadLeads(); }
    catch (e) { setMsg(err(e)); } finally { setBusy(false); }
  };
  const addDnc = async () => {
    setBusy(true); setMsg('');
    try { await api.post('/growth/dnc', newDnc); setNewDnc({ ...newDnc, recipient: '', reason: '' }); setMsg('Imeongezwa kwenye orodha ya kutowasiliana'); loadDnc(); }
    catch (e) { setMsg(err(e)); } finally { setBusy(false); }
  };

  const tabBtn = (key, label) => (
    <button type="button" onClick={() => setTab(key)} aria-pressed={tab === key}
      style={{ flex: 1, padding: '10px 0', border: 'none', background: 'none', fontWeight: 700, fontSize: 14, color: tab === key ? INK : MUTED, borderBottom: tab === key ? `2px solid ${INK}` : '2px solid transparent', cursor: 'pointer', fontFamily: 'inherit' }}>{label}</button>
  );

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#f7f9f9' }}>
      <Sidebar activePage={activePage} onNavigate={onNavigate} onLogout={onLogout} />
      <main style={{ marginLeft: 250, flex: 1, padding: 32, maxWidth: 900, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: INK }}>Kentexa Growth</h1>
        <p style={{ margin: 0, fontSize: 14, color: MUTED }}>Mfumo unapendekeza na kuandaa. Hakuna ujumbe unaotumwa kiotomatiki: unatumwa kwa mkono baada ya idhini.</p>
        <div style={{ display: 'flex', borderBottom: '1px solid #cfd9de' }}>
          {tabBtn('leads', 'Watarajiwa')}{tabBtn('queue', 'Idhini')}{tabBtn('dnc', 'Usitumiwe')}
        </div>
        {msg && <div role="status" style={{ fontSize: 14 }}>{msg}</div>}

        {tab === 'leads' && (
          <>
            <div style={card}>
              <Label>Ongeza mtarajiwa (ukurasa wa umma tu)</Label>
              <input aria-label="Jina la biashara" placeholder="Jina la biashara" value={newLead.name} onChange={(e) => setNewLead({ ...newLead, name: e.target.value })} style={input} />
              <select aria-label="Jukwaa" value={newLead.platform} onChange={(e) => setNewLead({ ...newLead, platform: e.target.value })} style={input}>
                {PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <input aria-label="Kiungo cha ukurasa wa umma" placeholder="https://" value={newLead.sourceUrl} onChange={(e) => setNewLead({ ...newLead, sourceUrl: e.target.value })} style={input} />
              <div style={{ display: 'flex', gap: 8 }}>
                <input aria-label="Aina ya biashara" placeholder="Aina (mfano: nguo)" value={newLead.category} onChange={(e) => setNewLead({ ...newLead, category: e.target.value })} style={input} />
                <input aria-label="Mahali" placeholder="Mahali (mfano: Kariakoo)" value={newLead.location} onChange={(e) => setNewLead({ ...newLead, location: e.target.value })} style={input} />
              </div>
              <button type="button" disabled={busy || !newLead.name || !newLead.sourceUrl} onClick={addLead} style={{ ...btn(true, busy), alignSelf: 'flex-start' }}>Ongeza</button>
            </div>
            {leads.map((l) => <LeadCard key={l.id} lead={l} features={kb.features} kbApproved={kb.approved} onChanged={loadLeads} setMsg={setMsg} />)}
          </>
        )}

        {tab === 'queue' && (
          <>
            {queue.length === 0 && <div style={{ fontSize: 14, color: MUTED }}>Hakuna rasimu zinazosubiri.</div>}
            {queue.map((d) => (
              <div key={d.id} style={card} data-testid={`draft-${d.id}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13, color: MUTED }}>
                  <span>{d.leadName} · {d.platform} · {d.action} · {d.language}</span>
                  <span>{d.status === 'approved' ? `Imeidhinishwa hadi ${new Date(d.approvedUntil).toLocaleDateString('sw-TZ')}` : 'Inasubiri idhini'}</span>
                </div>
                <div style={{ fontSize: 14, whiteSpace: 'pre-wrap', color: INK }}>{d.body}</div>
                {d.status === 'pending_approval' && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" disabled={busy} onClick={() => act(() => api.post(`/growth/drafts/${d.id}/approve`), 'Imeidhinishwa')} style={btn(true, busy)}>Idhinisha</button>
                    <button type="button" disabled={busy} onClick={() => act(() => api.post(`/growth/drafts/${d.id}/reject`), 'Imekataliwa')} style={btn(false, busy)}>Kataa</button>
                  </div>
                )}
                {d.status === 'approved' && (
                  <button type="button" disabled={busy} onClick={() => act(() => api.post(`/growth/drafts/${d.id}/sent`, { note: 'Imetumwa kwa mkono' }), 'Imerekodiwa kuwa imetumwa')} style={{ ...btn(true, busy), alignSelf: 'flex-start' }}>Nimetuma kwa mkono</button>
                )}
              </div>
            ))}
          </>
        )}

        {tab === 'dnc' && (
          <>
            <div style={card}>
              <Label>Ongeza kwenye orodha ya kutowasiliana</Label>
              <select aria-label="Jukwaa la usitumiwe" value={newDnc.platform} onChange={(e) => setNewDnc({ ...newDnc, platform: e.target.value })} style={input}>
                {PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <input aria-label="Kiungo au jina la mtumiaji" placeholder="Kiungo cha ukurasa" value={newDnc.recipient} onChange={(e) => setNewDnc({ ...newDnc, recipient: e.target.value })} style={input} />
              <input aria-label="Sababu" placeholder="Sababu" value={newDnc.reason} onChange={(e) => setNewDnc({ ...newDnc, reason: e.target.value })} style={input} />
              <button type="button" disabled={busy || !newDnc.recipient} onClick={addDnc} style={{ ...btn(true, busy), alignSelf: 'flex-start' }}>Ongeza</button>
            </div>
            {dnc.map((r) => (
              <div key={r.id} style={{ ...card, flexDirection: 'row', justifyContent: 'space-between', fontSize: 14 }}>
                <span style={{ wordBreak: 'break-all' }}>{r.platform} · {r.recipient}</span>
                <span style={{ color: MUTED }}>{r.reason || ''}</span>
              </div>
            ))}
          </>
        )}
      </main>
    </div>
  );
}
