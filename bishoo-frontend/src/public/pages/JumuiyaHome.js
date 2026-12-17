import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/api';
import { topicLabel } from '../utils/feedPresentation';
import WhoToFollow from '../components/WhoToFollow';
import { getBehaviourVisitorId } from '../hooks/useAnalytics';

/* Jumuiya landing (approved mockup, 2026-12-07): what a new visitor sees first.
   Hero with one promise and one action, the jumuiya to join, the people to follow,
   then a way to start one. Guests can read everything; joining asks for an account. */

const CSS = `
.kxjh{--ink:#101828;--muted:#667085;--line:#e7ebf2;--blue:#2457d6;min-height:100vh;background:#f7f9fc;color:var(--ink);font-family:inherit}
.kxjh *{box-sizing:border-box}
.kxjh-wrap{width:min(1120px,100%);margin:0 auto;padding:0 24px}
.kxjh-head{background:#fff;border-bottom:1px solid var(--line)}
.kxjh-top{height:64px;display:flex;align-items:center;justify-content:space-between;gap:14px}
.kxjh-brand{font-size:21px;font-weight:900;letter-spacing:-.6px;color:var(--ink)}
.kxjh-brand span{color:#2563eb}
.kxjh-btn{min-height:42px;padding:0 16px;border:1px solid #d8deea;border-radius:11px;background:#fff;color:var(--ink);font:inherit;font-size:14px;font-weight:750;cursor:pointer}
.kxjh-btn.primary{background:var(--blue);border-color:var(--blue);color:#fff}
.kxjh-btn:disabled{opacity:.55;cursor:wait}
.kxjh-hero{background:linear-gradient(120deg,#0b1533,#183779 72%,#2457d6);color:#fff}
.kxjh-hero-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:40px;align-items:center;padding:44px 0 40px}
.kxjh-eyebrow{font-size:13px;font-weight:800;letter-spacing:.08em;color:#9fb8ff}
.kxjh-hero h1{font-size:40px;line-height:1.12;letter-spacing:-1px;margin:10px 0 12px;text-wrap:balance}
.kxjh-hero p{max-width:600px;margin:0;color:#dce7ff;font-size:17px;line-height:1.6}
.kxjh-hero-actions{display:flex;gap:10px;margin-top:22px;flex-wrap:wrap}
.kxjh-hero .kxjh-btn{min-height:48px;padding:0 22px;font-size:15px;border-radius:12px}
.kxjh-hero .kxjh-btn.light{background:#fff;color:#1d4ed8;border-color:#fff}
.kxjh-hero .kxjh-btn.ghost{background:transparent;color:#fff;border-color:#ffffff80}
.kxjh-steps{background:#ffffff14;border:1px solid #ffffff29;border-radius:18px;padding:22px;display:flex;flex-direction:column;gap:16px;list-style:none;margin:0}
.kxjh-steps li{display:flex;gap:14px;align-items:flex-start}
.kxjh-step-n{width:32px;height:32px;border-radius:50%;background:#fff;color:#1d4ed8;font-weight:900;display:flex;align-items:center;justify-content:center;flex:none}
.kxjh-steps strong{display:block;font-size:15px}
.kxjh-steps span{display:block;font-size:13px;color:#dce7ff;margin-top:2px}
.kxjh-main{padding:28px 0 60px}
.kxjh-tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.kxjh-search{flex:1 1 360px;max-width:520px;min-height:46px;border:1px solid #d8deea;border-radius:11px;padding:0 14px;background:#fff;color:var(--ink);font:inherit;font-size:15px;outline:none}
.kxjh-topics{display:flex;gap:8px;overflow:auto;padding:2px 0 4px}
.kxjh-topic{border:1px solid var(--line);background:#fff;border-radius:999px;padding:9px 14px;font:inherit;font-size:13px;font-weight:700;white-space:nowrap;cursor:pointer;color:#344054}
.kxjh-topic[aria-pressed=true]{border-color:#2457d6;background:#edf3ff;color:#1d4ed8;font-weight:750}
.kxjh-tabs{display:flex;gap:8px;margin-top:14px}
.kxjh-tab{border:1px solid var(--line);border-radius:999px;background:#fff;padding:9px 16px;font:inherit;font-size:14px;font-weight:750;white-space:nowrap;cursor:pointer;color:var(--muted)}
.kxjh-tab[aria-pressed=true]{background:#eaf0ff;color:#1d4ed8;border-color:#c9d8ff}
.kxjh-section{margin-top:28px}
.kxjh-section-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:12px}
.kxjh-section-head h2{font-size:21px;letter-spacing:-.3px;margin:0}
.kxjh-section-head span{font-size:13px;color:var(--muted)}
.kxjh-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.kxjh-card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:10px;min-width:0}
.kxjh-card-top{display:flex;gap:12px;align-items:center;min-width:0}
.kxjh-avatar{width:48px;height:48px;flex:0 0 48px;border-radius:14px;background:#edf2ff;color:#244fc1;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:900}
.kxjh-card h3{font-size:16px;line-height:1.3;margin:0;overflow-wrap:anywhere}
.kxjh-card-sub{font-size:12px;color:var(--muted);margin-top:2px}
.kxjh-card p{font-size:14px;line-height:1.5;color:#475467;margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.kxjh-card-meta{font-size:12px;color:var(--muted)}
.kxjh-card-actions{margin-top:auto;display:flex;flex-direction:column;gap:8px}
.kxjh-card-actions .kxjh-btn{width:100%;min-height:40px;font-weight:800}
.kxjh-link{border:none;background:none;color:#1d4ed8;font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:4px 0;text-align:center}
.kxjh-empty,.kxjh-state{background:#fff;border:1px dashed #d5dce8;border-radius:15px;padding:26px;text-align:center;color:var(--muted);font-size:14px;line-height:1.6}
.kxjh-empty strong{display:block;color:var(--ink);font-size:16px;margin-bottom:5px}
.kxjh-error{color:#b42318}
.kxjh-start{margin-top:36px;background:#fff;border:1px solid var(--line);border-radius:18px;padding:24px;display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.kxjh-start div:first-child{flex:1 1 360px;min-width:0}
.kxjh-start strong{font-size:18px}
.kxjh-start p{margin:4px 0 0;font-size:14px;color:#475467;line-height:1.5}
.kxjh-start .kxjh-btn{min-height:44px;background:#101828;border-color:#101828;color:#fff;padding:0 20px;border-radius:12px}
@media(max-width:960px){.kxjh-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.kxjh-hero-grid{grid-template-columns:1fr;gap:24px;padding:30px 0 26px}.kxjh-hero h1{font-size:30px}}
@media(max-width:620px){.kxjh-wrap{padding-left:16px;padding-right:16px}.kxjh-grid{grid-template-columns:1fr}.kxjh-top{height:56px}.kxjh-brand{font-size:18px}.kxjh-hero h1{font-size:27px}.kxjh-hero p{font-size:15px}.kxjh-search{max-width:none}.kxjh-section-head{flex-direction:column;gap:2px}}
`;

const initials = (name) => String(name || 'J').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
const countLabel = (n) => `Wanachama ${Number(n || 0).toLocaleString('en-US')}`;

export default function JumuiyaHome({ onNavigate = () => {}, isLoggedIn = false }) {
  const [mine, setMine] = useState([]);
  const [discover, setDiscover] = useState([]);
  const [topics, setTopics] = useState([]);
  const [topic, setTopic] = useState('');
  const [tab, setTab] = useState('discover');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(null);
  const [recommendationOrder, setRecommendationOrder] = useState([]);
  const [recommendationReasons, setRecommendationReasons] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const requests = [
      isLoggedIn ? api.get('/communities', { params: { mine: '1' } }) : Promise.resolve({ data: [] }),
      api.get('/communities', { params: topic ? { topic } : {} }),
      api.get('/feed/topics'),
      api.get('/recommendations', { params: { surface: 'jumuiya' } }),
    ];
    const [mineResult, discoverResult, topicsResult, recommendationResult] = await Promise.allSettled(requests);
    if (mineResult.status === 'fulfilled') setMine(Array.isArray(mineResult.value?.data) ? mineResult.value.data : []);
    if (discoverResult.status === 'fulfilled') setDiscover(Array.isArray(discoverResult.value?.data) ? discoverResult.value.data : []);
    else setError('Imeshindikana kupakia jumuiya. Tafadhali jaribu tena.');
    if (topicsResult.status === 'fulfilled') setTopics(Array.isArray(topicsResult.value?.data) ? topicsResult.value.data : []);
    if (recommendationResult.status === 'fulfilled') {
      const items = recommendationResult.value?.data?.items || [];
      setRecommendationOrder(items.map((item) => Number(item.id)));
      setRecommendationReasons(Object.fromEntries(items.map((item) => [Number(item.id), item.reason || ''])));
      if (items.length) api.post('/recommendations/impressions', { surface: 'jumuiya', items: items.map((item) => ({ type: item.type, id: item.id, rank: item.rank })) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {});
    } else setRecommendationOrder([]);
    setLoading(false);
  }, [isLoggedIn, topic]);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const source = tab === 'mine' ? mine : discover;
    const q = query.trim().toLocaleLowerCase();
    if (!q) return tab === 'mine' || !recommendationOrder.length ? source : [...source].sort((a, b) => {
      const ai = recommendationOrder.indexOf(Number(a.id)); const bi = recommendationOrder.indexOf(Number(b.id));
      return (ai < 0 ? 9999 : ai) - (bi < 0 ? 9999 : bi);
    });
    return source.filter((c) => [c.name, c.purpose, topicLabel(c.topicKey)].some((v) => String(v || '').toLocaleLowerCase().includes(q)));
  }, [tab, mine, discover, query, recommendationOrder]);

  const join = async (community) => {
    if (!isLoggedIn) { onNavigate('PublicLogin'); return; }
    setJoining(community.id);
    try {
      const result = await api.post(`/communities/${community.id}/join`);
      api.post('/recommendations/click', { surface: 'jumuiya', type: 'community', id: Number(community.id) }, { headers: { 'x-kx-visitor': getBehaviourVisitorId() || '' } }).catch(() => {});
      const updated = result?.data || community;
      setDiscover((old) => old.filter((item) => item.id !== community.id));
      if (updated.myStatus === 'active') {
        setMine((old) => [updated, ...old.filter((item) => item.id !== updated.id)]);
      } else {
        setDiscover((old) => [{ ...community, ...updated }, ...old]);
      }
    } catch {
      setError('Hatukuweza kukamilisha ombi lako. Tafadhali jaribu tena.');
    } finally {
      setJoining(null);
    }
  };

  const openCommunity = (id) => onNavigate(`Community-${id}`);
  const startOwn = () => (isLoggedIn ? onNavigate('CreateCommunity') : onNavigate('PublicLogin'));
  const scrollToList = () => document.getElementById('jumuiya-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <main className="kxjh">
      <style>{CSS}</style>
      <header className="kxjh-head">
        <div className="kxjh-wrap kxjh-top">
          <div className="kxjh-brand">kentexa<span>.</span> <span style={{ color: '#667085', fontSize: 14, fontWeight: 700, letterSpacing: 0 }}> / Jumuiya</span></div>
          {isLoggedIn ? (
            <button type="button" className="kxjh-btn" onClick={() => onNavigate('Home')}>Rudi Mwanzo</button>
          ) : (
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="kxjh-btn" onClick={() => onNavigate('PublicLogin')}>Ingia</button>
              <button type="button" className="kxjh-btn primary" onClick={() => onNavigate('PublicLogin')}>Jisajili bure</button>
            </div>
          )}
        </div>
      </header>

      <section className="kxjh-hero">
        <div className="kxjh-wrap kxjh-hero-grid">
          <div style={{ minWidth: 0 }}>
            <div className="kxjh-eyebrow">JUMUIYA ZA KENTEXA</div>
            <h1>Jiunge na watu wenye malengo kama yako</h1>
            <p>Jumuiya ni makundi ya kutafuta, kuuliza na kushirikiana. Jiunge kwa bonyeza moja, na uone mijadala ya kwanza papo hapo.</p>
            <div className="kxjh-hero-actions">
              <button type="button" className="kxjh-btn light" onClick={scrollToList}>Chagua jumuiya ya kujiunga</button>
              <button type="button" className="kxjh-btn ghost" onClick={startOwn}>Anzisha jumuiya yako</button>
            </div>
          </div>
          <ol className="kxjh-steps" aria-label="Hatua za kujiunga">
            <li><span className="kxjh-step-n">1</span><div><strong>Chagua jumuiya</strong><span>Mada au mji unaokuvutia.</span></div></li>
            <li><span className="kxjh-step-n">2</span><div><strong>Jiunge kwa bonyeza moja</strong><span>Akaunti inahitajika. Inachukua sekunde 30.</span></div></li>
            <li><span className="kxjh-step-n">3</span><div><strong>Uliza au shiriki</strong><span>Chapisho lako la kwanza linaonekana kwa wanachama.</span></div></li>
          </ol>
        </div>
      </section>

      <div className="kxjh-wrap kxjh-main">
        <div className="kxjh-tools">
          <input className="kxjh-search" aria-label="Tafuta jumuiya" placeholder="Tafuta jumuiya au mada..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>

        {topics.length > 0 && (
          <div className="kxjh-topics" aria-label="Chuja kwa mada" style={{ marginTop: 14 }}>
            <button type="button" className="kxjh-topic" aria-pressed={!topic} onClick={() => setTopic('')}>Mada zote</button>
            {topics.map((item) => {
              const key = item.key || item.topicKey;
              if (!key) return null;
              return <button type="button" key={key} className="kxjh-topic" aria-pressed={topic === key} onClick={() => setTopic(topic === key ? '' : key)}>{item.label || item.name || topicLabel(key)}</button>;
            })}
          </div>
        )}

        {isLoggedIn && (
          <div className="kxjh-tabs" role="group" aria-label="Chagua jumuiya">
            <button type="button" className="kxjh-tab" aria-pressed={tab === 'discover'} onClick={() => setTab('discover')}>Gundua jumuiya</button>
            <button type="button" className="kxjh-tab" aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>Jumuiya zangu ({mine.length})</button>
          </div>
        )}

        {error && <div className="kxjh-state kxjh-error" role="alert" style={{ marginTop: 16 }}>{error} <button type="button" className="kxjh-btn" onClick={load}>Jaribu tena</button></div>}

        <section className="kxjh-section" id="jumuiya-list">
          <div className="kxjh-section-head">
            <h2>{tab === 'mine' ? 'Jumuiya ulizojiunga' : 'Jumuiya za kujiunga leo'}</h2>
            <span>{loading ? 'Inapakia...' : `${visible.length} jumuiya`}</span>
          </div>

          {loading ? <div className="kxjh-state" role="status">Tunatafuta jumuiya...</div> : visible.length === 0 ? (
            <div className="kxjh-empty">
              <strong>{tab === 'mine' ? 'Bado hujajiunga na jumuiya' : query ? 'Hakuna jumuiya zilizolingana na utafutaji wako' : 'Bado hakuna jumuiya kwenye mada hii'}</strong>
              {tab === 'mine' ? 'Gundua jumuiya zinazokuvutia na ujiunge ili zionekane hapa.' : 'Jaribu mada nyingine au fungua jumuiya mpya.'}
              <div style={{ marginTop: 14 }}>
                {tab === 'mine' ? <button type="button" className="kxjh-btn primary" onClick={() => setTab('discover')}>Gundua jumuiya</button> : <button type="button" className="kxjh-btn primary" onClick={startOwn}>Fungua jumuiya</button>}
              </div>
            </div>
          ) : (
            <div className="kxjh-grid">
              {visible.map((community) => {
                const joined = community.myStatus === 'active';
                return (
                  <article className="kxjh-card" key={community.id} data-testid={`community-card-${community.id}`}>
                    <div className="kxjh-card-top">
                      <div className="kxjh-avatar" aria-hidden="true">{initials(community.name)}</div>
                      <div style={{ minWidth: 0 }}>
                        <h3>{community.name}</h3>
                        <div className="kxjh-card-sub">{topicLabel(community.topicKey)} · {community.joinPolicy === 'request' ? 'Kwa ombi' : 'Wazi kwa wote'}</div>
                      </div>
                    </div>
                    <p>{community.purpose || 'Karibu kushiriki kwenye jumuiya hii.'}</p>
                    {recommendationReasons[community.id] && <div className="kxjh-card-meta" style={{ color: '#1d4ed8' }}>{recommendationReasons[community.id]}</div>}
                    <div className="kxjh-card-meta">{countLabel(community.memberCount)}</div>
                    <div className="kxjh-card-actions">
                      {tab === 'mine' ? (
                        <button type="button" className="kxjh-btn primary" onClick={() => openCommunity(community.id)}>Fungua jumuiya</button>
                      ) : (
                        <button type="button" className="kxjh-btn primary" disabled={joining === community.id || community.myStatus === 'pending' || joined} onClick={() => join(community)}>
                          {joining === community.id ? 'Inatuma...' : community.myStatus === 'pending' ? 'Ombi limetumwa' : community.joinPolicy === 'request' ? 'Omba kujiunga' : 'Jiunge'}
                        </button>
                      )}
                      <button type="button" className="kxjh-link" onClick={() => openCommunity(community.id)}>Angalia jumuiya</button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {tab === 'discover' && !query.trim() && (
          <section className="kxjh-section" aria-label="Watu wa kufuata">
            <WhoToFollow isLoggedIn={isLoggedIn} onNavigate={onNavigate} limit={6} />
          </section>
        )}

        <div className="kxjh-start">
          <div>
            <strong>Hakuna jumuiya inayokufaa?</strong>
            <p>Anzisha yako kwa dakika mbili. Wewe ndiye msimamizi, na watu wa kwanza wanajiunga kwa mwaliko.</p>
          </div>
          <button type="button" className="kxjh-btn" onClick={startOwn}>Anzisha jumuiya</button>
        </div>
      </div>
    </main>
  );
}
