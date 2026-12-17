import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';
import BackBar from '../components/BackBar';

const CATEGORIES = [
  { id: 'all', label: 'Yote' },
  { id: 'start', label: 'Kuanza' },
  { id: 'social', label: 'Jamii na machapisho' },
  { id: 'business', label: 'Biashara na mauzo' },
  { id: 'tools', label: 'Zana za kazi' },
  { id: 'account', label: 'Akaunti na usalama' },
];

const ARTICLES = [
  { id: 'start', category: 'start', title: 'Anza kutumia Kentexa', summary: 'Jifunze maeneo makuu ya Kentexa na pa kuanzia.', steps: ['Fungua Mwanzo kuona machapisho na mijadala ya watu.', 'Tumia Gundua kutafuta watu, biashara, bidhaa, huduma na mada.', 'Fungua Jumuiya ili kupata watu wenye maslahi yanayofanana.', 'Kamilisha wasifu wako ili watu wakutambue kwa urahisi.'], action: 'Home', actionLabel: 'Fungua Mwanzo' },
  { id: 'search', category: 'start', title: 'Tafuta watu, biashara na huduma', summary: 'Tumia sehemu ya Gundua kupata unachohitaji.', steps: ['Fungua Gundua.', 'Andika jina au neno linaloelezea unachotafuta.', 'Chunguza matokeo yanayohusiana na ufunue ukurasa unaokuvutia.'], action: 'Search', actionLabel: 'Fungua Gundua' },
  { id: 'post', category: 'social', title: 'Shiriki chapisho', summary: 'Shiriki wazo, swali au taarifa na watu kwenye Kentexa.', steps: ['Rudi kwenye Mwanzo.', 'Tumia kitufe cha kuandika chapisho.', 'Andika ujumbe wako na kagua kabla ya kuchapisha.', 'Chagua mwonekano unaofaa ikiwa chaguo hilo litaonyeshwa.'], action: 'Home', actionLabel: 'Fungua Mwanzo' },
  { id: 'communities', category: 'social', title: 'Jiunge na Jumuiya', summary: 'Pata makundi yanayozungumzia mada unazopenda.', steps: ['Fungua Jumuiya.', 'Tafuta jumuiya kwa mada au jina.', 'Fungua jumuiya husika na utumie chaguo la kujiunga linaloonyeshwa.'], action: 'JumuiyaHome', actionLabel: 'Gundua Jumuiya' },
  { id: 'community-create', category: 'social', title: 'Anzisha Jumuiya yako', summary: 'Anza jumuiya ya watu wenye lengo au maslahi yanayofanana.', steps: ['Fungua sehemu ya Jumuiya.', 'Chagua kuunda jumuiya ikiwa chaguo hilo linapatikana kwenye akaunti yako.', 'Weka jina na maelezo yanayoeleza madhumuni ya jumuiya.', 'Kagua taarifa zako kabla ya kuunda.'], action: 'CreateCommunity', actionLabel: 'Fungua kuunda Jumuiya' },
  { id: 'business', category: 'business', title: 'Fungua au simamia biashara', summary: 'Tumia wasifu wa biashara kuonyesha unachouza au huduma zako.', steps: ['Fungua Biashara zangu.', 'Chagua biashara iliyopo au chaguo la kuongeza biashara.', 'Jaza taarifa zinazohitajika na uhakiki mawasiliano.', 'Tumia ukurasa wa biashara kusimamia taarifa zake.'], action: 'MyBusinesses', actionLabel: 'Fungua Biashara zangu' },
  { id: 'products', category: 'business', title: 'Onyesha bidhaa zako', summary: 'Wateja waweze kugundua bidhaa kupitia biashara yako.', steps: ['Fungua Biashara zangu na uchague biashara husika.', 'Fungua sehemu ya kusimamia bidhaa ikiwa imewezeshwa kwa biashara yako.', 'Ongeza picha, jina, maelezo na bei sahihi.', 'Kagua taarifa kabla ya kuhifadhi au kuchapisha.'], action: 'MyBusinesses', actionLabel: 'Fungua Biashara zangu' },
  { id: 'services', category: 'business', title: 'Tafuta au tangaza huduma', summary: 'Kentexa ina sehemu ya kugundua huduma na watoa huduma.', steps: ['Fungua Huduma kutafuta watoa huduma.', 'Tumia utafutaji kuchuja huduma unayohitaji.', 'Ili kutangaza huduma zako, fungua biashara yako na angalia chaguo la huduma linalopatikana kwa akaunti yako.'], action: 'Services', actionLabel: 'Angalia Huduma' },
  { id: 'resale', category: 'business', title: 'Tumia Uza Tena', summary: 'Gundua sehemu ya Uza Tena kwa bidhaa zinazouzwa tena.', steps: ['Fungua Uza Tena.', 'Chunguza bidhaa na taarifa za muuzaji.', 'Soma maelezo na masharti ya muuzaji kabla ya kuwasiliana au kufanya malipo.'], action: 'UzaTena', actionLabel: 'Fungua Uza Tena' },
  { id: 'pos', category: 'tools', title: 'Anza na Kentexa POS', summary: 'POS husaidia kurekodi mauzo, risiti na stoo kwa biashara.', steps: ['Fungua Biashara zangu na uchague biashara yako.', 'Hakikisha una ruhusa ya kutumia POS kwenye biashara hiyo.', 'Fungua POS kupitia zana za biashara.', 'Rekodi mauzo kwa taarifa sahihi na kagua kabla ya kuthibitisha.'], action: 'MyBusinesses', actionLabel: 'Fungua Biashara zangu' },
  { id: 'inbox', category: 'tools', title: 'Pata ujumbe wako kwenye Inbox', summary: 'Tumia Inbox kufuatilia mazungumzo yako.', steps: ['Fungua Inbox kutoka kwenye menyu ya chini au sehemu husika ya akaunti.', 'Chagua mazungumzo unayotaka kufungua.', 'Andika ujumbe wako na utume.', 'Usishiriki nenosiri, PIN au taarifa nyeti kwenye mazungumzo.'], action: 'SellerInbox', actionLabel: 'Fungua Inbox' },
  { id: 'alerts', category: 'account', title: 'Dhibiti arifa', summary: 'Arifa hukusaidia kuona taarifa mpya za akaunti na shughuli zako.', steps: ['Fungua Arifa.', 'Soma taarifa mpya na ufungue inayohitaji hatua.', 'Kagua ruhusa za notifications kwenye kifaa chako ikiwa arifa hazionekani.'], action: 'Activity', actionLabel: 'Fungua Arifa' },
  { id: 'safety', category: 'account', title: 'Jilinde unapofanya biashara', summary: 'Fuata tahadhari za msingi unapowasiliana au kufanya malipo.', steps: ['Thibitisha utambulisho na maelezo ya biashara kabla ya kufanya muamala.', 'Usitume nenosiri, OTP au PIN kwa mtu mwingine.', 'Kagua bidhaa, bei, gharama za usafirishaji na masharti kabla ya kulipa.', 'Tumia njia rasmi za mawasiliano na ripoti jambo linalotia shaka.'], action: 'Activity', actionLabel: 'Fungua Arifa' },
];

const buttonStyle = { minHeight: 42, border: '1px solid #dbe3ec', borderRadius: 10, padding: '8px 12px', background: '#fff', color: '#1e293b', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
const primaryStyle = { ...buttonStyle, background: '#1d4ed8', borderColor: '#1d4ed8', color: '#fff' };

/** Kentexa Help & Learning Centre with a persistent private chat with Ester. */
export default function KentexaGuide({ onNavigate, isLoggedIn }) {
  const { t } = useTranslation();
  const [section, setSection] = useState('learn');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [selectedArticle, setSelectedArticle] = useState(null);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [preferenceBusy, setPreferenceBusy] = useState(false);
  const [personalizedEnabled, setPersonalizedEnabled] = useState(true);

  useEffect(() => {
    let alive = true;
    if (!isLoggedIn) { setLoading(false); return () => { alive = false; }; }
    api.get('/recommendations/preferences').then(({ data }) => {
      if (alive) setPersonalizedEnabled(data?.personalizedEnabled !== false);
    }).catch(() => {});
    api.get('/guide/thread').then(({ data }) => {
      if (!alive) return;
      setMessages((Array.isArray(data?.messages) ? data.messages : []).map((m) => ({
        from: m.sender === 'user' ? 'user' : 'guide', text: m.content, answered: m.answered,
        id: m.id, kind: m.kind || 'chat', title: m.title || '', actionLabel: m.actionLabel || '',
        actionPage: m.actionPage || '', actionParam: m.actionParam || '', actionUrl: m.actionUrl || '',
      })));
      setRemindersEnabled(data?.remindersEnabled !== false);
    }).catch(() => {
      if (alive) setMessages([{ from: 'guide', text: t('guide.error'), answered: false }]);
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [isLoggedIn, t]);

  const visibleArticles = useMemo(() => ARTICLES.filter((a) => {
    const matchesCategory = category === 'all' || a.category === category;
    const haystack = (a.title + ' ' + a.summary + ' ' + a.steps.join(' ')).toLowerCase();
    return matchesCategory && (!query.trim() || haystack.includes(query.trim().toLowerCase()));
  }), [category, query]);

  const send = async (e) => {
    e?.preventDefault();
    const q = question.trim();
    if (q.length < 2 || busy) return;
    setMessages((m) => [...m, { from: 'user', text: q }]);
    setQuestion('');
    setBusy(true);
    try {
      const r = await api.post('/guide/ask', { question: q });
      setMessages((m) => [...m, { from: 'guide', text: r.data?.text || t('guide.fallback'),
        answered: !!r.data?.answered, actionLabel: r.data?.actionLabel || '', actionPage: r.data?.actionPage || '',
        actionParam: r.data?.actionParam || '', actionUrl: r.data?.actionUrl || '' }]);
    } catch {
      setMessages((m) => [...m, { from: 'guide', text: t('guide.error'), answered: false }]);
    } finally { setBusy(false); }
  };

  const openAction = (m) => {
    if (m.actionUrl) { window.location.assign(m.actionUrl); return; }
    if (!m.actionPage) return;
    if (m.actionPage === 'CustomerProfile') { onNavigate('CustomerProfile', { editField: m.actionParam || 'phone' }); return; }
    onNavigate(m.actionParam ? `${m.actionPage}-${m.actionParam}` : m.actionPage);
  };

  const togglePreference = async (key, current, setter) => {
    if (preferenceBusy) return;
    setPreferenceBusy(true);
    try {
      const { data } = await api.patch(key, { [key.includes('recommendations') ? 'personalizedEnabled' : 'remindersEnabled']: !current });
      setter(key.includes('recommendations') ? data?.personalizedEnabled === true : data?.remindersEnabled === true);
    } catch { setMessages((m) => [...m, { from: 'guide', text: t('guide.error'), answered: false }]); }
    finally { setPreferenceBusy(false); }
  };

  if (!isLoggedIn) return <div style={{ padding: 16 }}><BackBar title="Kituo cha Msaada" onBack={() => onNavigate('back')} /><p style={{ fontSize: 15 }}>{t('guide.login')}</p></div>;

  return (
    <div data-testid="guide-page" style={{ display: 'flex', flexDirection: 'column', height: '100dvh', minHeight: 0, overflow: 'hidden', background: '#f8fafc', color: '#0f172a' }}>
      <BackBar title="Kituo cha Msaada" onBack={() => onNavigate('back')} />
      <div style={{ padding: '12px 16px 10px', background: '#fff', borderBottom: '1px solid #e2e8f0' }}>
        <div style={{ fontSize: 19, fontWeight: 850, lineHeight: 1.25 }}>Jifunze kutumia Kentexa</div>
        <div style={{ color: '#64748b', fontSize: 13, marginTop: 4 }}>Miongozo ya hatua kwa hatua. Ukikwama, muulize Ester.</div>
        <div role="tablist" aria-label="Sehemu za msaada" style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button type="button" role="tab" aria-selected={section === 'learn'} onClick={() => setSection('learn')} style={section === 'learn' ? primaryStyle : buttonStyle}>Miongozo</button>
          <button type="button" role="tab" aria-selected={section === 'ask'} onClick={() => setSection('ask')} style={section === 'ask' ? primaryStyle : buttonStyle}>Muulize Ester</button>
        </div>
      </div>

      {section === 'learn' ? (
        <main data-testid="guide-learning-centre" style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: 16 }}>
          {selectedArticle ? (
            <article data-testid="guide-article">
              <button type="button" onClick={() => setSelectedArticle(null)} style={{ ...buttonStyle, marginBottom: 14 }}>← Rudi kwenye miongozo</button>
              <div style={{ color: '#1d4ed8', fontSize: 12, fontWeight: 800, marginBottom: 6 }}>MWONGOZO WA KENTEXA</div>
              <h2 style={{ fontSize: 21, lineHeight: 1.25, margin: '0 0 8px' }}>{selectedArticle.title}</h2>
              <p style={{ color: '#475569', fontSize: 14, lineHeight: 1.5, margin: '0 0 18px' }}>{selectedArticle.summary}</p>
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 14 }}>
                <h3 style={{ fontSize: 15, margin: '0 0 12px' }}>Hatua za kufuata</h3>
                <ol style={{ margin: 0, paddingLeft: 21, display: 'grid', gap: 12 }}>
                  {selectedArticle.steps.map((step, i) => <li key={i} style={{ paddingLeft: 3, fontSize: 14, lineHeight: 1.5 }}>{step}</li>)}
                </ol>
              </div>
              <p style={{ color: '#64748b', fontSize: 12, lineHeight: 1.45, margin: '12px 0' }}>Baadhi ya chaguo huonekana kulingana na aina ya akaunti na ruhusa zako. Ikiwa huoni chaguo fulani, muulize Ester au wasiliana na msaada.</p>
              <button type="button" onClick={() => onNavigate(selectedArticle.action)} style={{ ...primaryStyle, width: '100%', minHeight: 48 }}>{selectedArticle.actionLabel} →</button>
              <button type="button" onClick={() => { setSelectedArticle(null); setSection('ask'); setQuestion(`Nahitaji msaada kuhusu: ${selectedArticle.title}`); }} style={{ ...buttonStyle, width: '100%', marginTop: 8 }}>Nahitaji msaada zaidi</button>
            </article>
          ) : (
            <>
              <label htmlFor="guide-search" style={{ display: 'block', fontSize: 13, fontWeight: 750, marginBottom: 6 }}>Tafuta mwongozo</label>
              <input id="guide-search" data-testid="guide-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Mfano: Jumuiya, POS, biashara..." style={{ width: '100%', boxSizing: 'border-box', height: 44, border: '1px solid #cbd5e1', borderRadius: 11, padding: '0 13px', fontSize: 15, background: '#fff' }} />
              <div aria-label="Chuja kwa mada" style={{ display: 'flex', gap: 7, overflowX: 'auto', padding: '12px 0', scrollbarWidth: 'none' }}>
                {CATEGORIES.map((c) => <button key={c.id} type="button" onClick={() => setCategory(c.id)} aria-pressed={category === c.id} style={{ ...buttonStyle, whiteSpace: 'nowrap', background: category === c.id ? '#eff6ff' : '#fff', borderColor: category === c.id ? '#93c5fd' : '#dbe3ec', color: category === c.id ? '#1d4ed8' : '#334155' }}>{c.label}</button>)}
              </div>
              <div style={{ display: 'grid', gap: 9 }}>
                {visibleArticles.map((article) => (
                  <button key={article.id} type="button" data-testid="guide-article-card" onClick={() => setSelectedArticle(article)} style={{ width: '100%', textAlign: 'left', padding: 14, border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
                    <span style={{ display: 'block', fontSize: 15, fontWeight: 800, color: '#0f172a' }}>{article.title}</span>
                    <span style={{ display: 'block', fontSize: 13, color: '#64748b', lineHeight: 1.45, marginTop: 4 }}>{article.summary}</span>
                    <span style={{ display: 'block', color: '#1d4ed8', fontSize: 12, fontWeight: 800, marginTop: 8 }}>Soma mwongozo →</span>
                  </button>
                ))}
                {visibleArticles.length === 0 && <p role="status" style={{ color: '#64748b', fontSize: 14 }}>Hakuna mwongozo uliopatikana. Jaribu neno jingine au muulize Ester.</p>}
              </div>
            </>
          )}
        </main>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, flexWrap: 'wrap', padding: '8px 16px', background: '#fff' }}>
            <button type="button" data-testid="guide-reminder-preference" onClick={() => togglePreference('/guide/preferences', remindersEnabled, setRemindersEnabled)} disabled={preferenceBusy} style={{ border: 'none', background: 'transparent', color: '#536471', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>{remindersEnabled ? 'Sitaki vikumbusho vya Ester' : 'Washa vikumbusho vya Ester'}</button>
            <button type="button" data-testid="guide-personalization-preference" onClick={() => togglePreference('/recommendations/preferences', personalizedEnabled, setPersonalizedEnabled)} disabled={preferenceBusy} style={{ border: 'none', background: 'transparent', color: '#536471', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>{personalizedEnabled ? 'Zima mapendekezo binafsi' : 'Washa mapendekezo binafsi'}</button>
          </div>
          <div data-testid="guide-thread" aria-live="polite" style={{ flex: '1 1 auto', minHeight: 0, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', overscrollBehavior: 'contain', background: '#fff' }}>
            {loading && <span role="status" style={{ color: '#536471', fontSize: 13 }}>Inapakia mazungumzo...</span>}
            {!loading && messages.length === 0 && <p data-testid="guide-intro" style={{ color: '#536471', fontSize: 14, margin: 0 }}>{t('guide.intro')}</p>}
            {messages.map((m, i) => <div key={m.id || i} data-testid={m.from === 'user' ? 'guide-msg-user' : 'guide-msg-guide'} style={{ alignSelf: m.from === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: '9px 12px', borderRadius: 14, background: m.from === 'user' ? '#1d4ed8' : '#f1f5f9', color: m.from === 'user' ? '#fff' : '#0f1419', fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {m.title && <div style={{ fontWeight: 800, marginBottom: 5 }}>{m.title}</div>}{m.text}
              {m.actionLabel && (m.actionPage || m.actionUrl) && <button type="button" data-testid="guide-action" onClick={() => openAction(m)} style={{ display: 'block', marginTop: 10, minHeight: 38, padding: '0 14px', border: 'none', borderRadius: 20, background: '#1d4ed8', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>{m.actionLabel}</button>}
            </div>)}
            {busy && <span style={{ color: '#536471', fontSize: 13 }}>{t('guide.typing')}</span>}
          </div>
          <form onSubmit={send} style={{ display: 'flex', flex: '0 0 auto', gap: 8, padding: '10px 16px max(12px, env(safe-area-inset-bottom))', borderTop: '1px solid #eff3f4', background: '#fff', position: 'relative', zIndex: 1 }}>
            <input data-testid="guide-input" value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)} placeholder={t('guide.placeholder')} aria-label={t('guide.placeholder')} style={{ flex: 1, minWidth: 0, height: 42, borderRadius: 21, border: '1px solid #cfd9de', padding: '0 14px', fontSize: 15, fontFamily: 'inherit' }} />
            <button type="submit" data-testid="guide-send" disabled={busy || loading || question.trim().length < 2} style={{ height: 42, padding: '0 16px', borderRadius: 21, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.6 : 1 }}>{t('guide.send')}</button>
          </form>
        </>
      )}
    </div>
  );
}
