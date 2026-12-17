import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';
import BackBar from '../components/BackBar';

const QUICK_LINKS = [
  { label: 'Mwanzo', description: 'Habari na machapisho', page: 'Home' },
  { label: 'Gundua', description: 'Tafuta watu na biashara', page: 'Search' },
  { label: 'Jumuiya', description: 'Jiunge na makundi', page: 'JumuiyaHome' },
  { label: 'Biashara zangu', description: 'Fungua au simamia biashara', page: 'MyBusinesses' },
  { label: 'Huduma', description: 'Tafuta watoa huduma', page: 'Services' },
  { label: 'Uza Tena', description: 'Vitu vilivyotumika', page: 'UzaTena' },
  { label: 'Inbox', description: 'Ujumbe wako', page: 'SellerInbox' },
  { label: 'Arifa', description: 'Taarifa zako', page: 'Activity' },
];

/** Private, persistent support thread with Ester. Answers use the approved feature knowledge base. */
export default function KentexaGuide({ onNavigate, isLoggedIn }) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [preferenceBusy, setPreferenceBusy] = useState(false);
  const [personalizedEnabled, setPersonalizedEnabled] = useState(true);

  useEffect(() => {
    let alive = true;
    if (!isLoggedIn) {
      setLoading(false);
      return () => { alive = false; };
    }
    api.get('/recommendations/preferences').then(({ data }) => {
      if (alive) setPersonalizedEnabled(data?.personalizedEnabled !== false);
    }).catch(() => {});
    api.get('/guide/thread')
      .then(({ data }) => {
        if (!alive) return;
        setMessages((Array.isArray(data?.messages) ? data.messages : []).map((m) => ({
          from: m.sender === 'user' ? 'user' : 'guide',
          text: m.content,
          answered: m.answered,
          id: m.id,
          kind: m.kind || 'chat',
          title: m.title || '',
          actionLabel: m.actionLabel || '',
          actionPage: m.actionPage || '',
          actionParam: m.actionParam || '',
          actionUrl: m.actionUrl || '',
        })));
        setRemindersEnabled(data?.remindersEnabled !== false);
      })
      .catch(() => {
        if (alive) setMessages([{ from: 'guide', text: t('guide.error'), answered: false }]);
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [isLoggedIn, t]);

  const send = async (e) => {
    e?.preventDefault();
    const q = question.trim();
    if (q.length < 2 || busy) return;
    setMessages((m) => [...m, { from: 'user', text: q }]);
    setQuestion('');
    setBusy(true);
    try {
      const r = await api.post('/guide/ask', { question: q });
      setMessages((m) => [...m, {
        from: 'guide',
        text: r.data?.text || t('guide.fallback'),
        answered: !!r.data?.answered,
        actionLabel: r.data?.actionLabel || '',
        actionPage: r.data?.actionPage || '',
        actionParam: r.data?.actionParam || '',
        actionUrl: r.data?.actionUrl || '',
      }]);
    } catch {
      setMessages((m) => [...m, { from: 'guide', text: t('guide.error'), answered: false }]);
    } finally {
      setBusy(false);
    }
  };

  const openAction = (m) => {
    if (m.actionUrl) { window.location.assign(m.actionUrl); return; }
    if (!m.actionPage) return;
    if (m.actionPage === 'CustomerProfile') {
      onNavigate('CustomerProfile', { editField: m.actionParam || 'phone' });
      return;
    }
    onNavigate(m.actionParam ? `${m.actionPage}-${m.actionParam}` : m.actionPage);
  };

  const toggleReminders = async () => {
    if (preferenceBusy) return;
    setPreferenceBusy(true);
    try {
      const next = !remindersEnabled;
      const { data } = await api.patch('/guide/preferences', { remindersEnabled: next });
      setRemindersEnabled(data?.remindersEnabled === true);
    } catch {
      setMessages((m) => [...m, { from: 'guide', text: t('guide.error'), answered: false }]);
    } finally {
      setPreferenceBusy(false);
    }
  };

  const togglePersonalization = async () => {
    if (preferenceBusy) return;
    setPreferenceBusy(true);
    try {
      const next = !personalizedEnabled;
      const { data } = await api.patch('/recommendations/preferences', { personalizedEnabled: next });
      setPersonalizedEnabled(data?.personalizedEnabled === true);
    } catch {
      setMessages((m) => [...m, { from: 'guide', text: t('guide.error'), answered: false }]);
    } finally {
      setPreferenceBusy(false);
    }
  };

  if (!isLoggedIn) {
    return (
      <div style={{ padding: 16 }}>
        <BackBar title="Ester" onBack={() => onNavigate('back')} />
        <p style={{ fontSize: 15 }}>{t('guide.login')}</p>
      </div>
    );
  }

  return (
    <div data-testid="guide-page" style={{ display: 'flex', flexDirection: 'column', height: '100dvh', minHeight: 0, overflow: 'hidden', background: '#fff' }}>
      <BackBar title="Ester" onBack={() => onNavigate('back')} />
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 16px 8px' }}>
        <button type="button" data-testid="guide-reminder-preference" onClick={toggleReminders} disabled={preferenceBusy}
          style={{ border: 'none', background: 'transparent', color: '#536471', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>
          {remindersEnabled ? 'Sitaki vikumbusho vya Ester' : 'Washa vikumbusho vya Ester'}
        </button>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 16px 8px' }}>
        <button type="button" data-testid="guide-personalization-preference" onClick={togglePersonalization} disabled={preferenceBusy}
          style={{ border: 'none', background: 'transparent', color: '#536471', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>
          {personalizedEnabled ? 'Zima mapendekezo binafsi' : 'Washa mapendekezo binafsi'}
        </button>
      </div>
      <section aria-label="Sehemu za Kentexa" data-testid="guide-directory" style={{ padding: '4px 16px 12px', borderBottom: '1px solid #eff3f4' }}>
        <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', marginBottom: 3 }}>Unataka kufanya nini Kentexa?</div>
        <div style={{ fontSize: 13, color: '#64748b', marginBottom: 9 }}>Chagua sehemu unayotaka kufungua. Unaweza pia kumuuliza Ester swali.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          {QUICK_LINKS.map((item) => (
            <button key={item.page} type="button" data-testid="guide-directory-link" onClick={() => onNavigate(item.page)}
              style={{ minWidth: 0, minHeight: 52, padding: '8px 10px', textAlign: 'left', border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
              <span style={{ display: 'block', color: '#1d4ed8', fontSize: 13, fontWeight: 800 }}>{item.label}</span>
              <span style={{ display: 'block', color: '#64748b', fontSize: 11, marginTop: 2 }}>{item.description}</span>
            </button>
          ))}
        </div>
      </section>
      <div data-testid="guide-thread" aria-live="polite" style={{ flex: '1 1 auto', minHeight: 0, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', overscrollBehavior: 'contain' }}>
        {loading && <span role="status" style={{ color: '#536471', fontSize: 13 }}>Inapakia mazungumzo...</span>}
        {!loading && messages.length === 0 && <p data-testid="guide-intro" style={{ color: '#536471', fontSize: 14, margin: 0 }}>{t('guide.intro')}</p>}
        {messages.map((m, i) => (
          <div key={i} data-testid={m.from === 'user' ? 'guide-msg-user' : 'guide-msg-guide'}
            style={{ alignSelf: m.from === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: '9px 12px', borderRadius: 14,
              background: m.from === 'user' ? '#1d4ed8' : '#f1f5f9', color: m.from === 'user' ? '#fff' : '#0f1419',
              fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {m.title && <div style={{ fontWeight: 800, marginBottom: 5 }}>{m.title}</div>}
            {m.text}
            {(m.actionLabel && (m.actionPage || m.actionUrl)) && (
              <button type="button" data-testid="guide-action" onClick={() => openAction(m)}
                style={{ display: 'block', marginTop: 10, minHeight: 38, padding: '0 14px', border: 'none', borderRadius: 20, background: '#1d4ed8', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
                {m.actionLabel}
              </button>
            )}
          </div>
        ))}
        {busy && <span style={{ color: '#536471', fontSize: 13 }}>{t('guide.typing')}</span>}
      </div>
      <form onSubmit={send} style={{ display: 'flex', flex: '0 0 auto', gap: 8, padding: '10px 16px max(12px, env(safe-area-inset-bottom))', borderTop: '1px solid #eff3f4', background: '#fff', position: 'relative', zIndex: 1 }}>
        <input data-testid="guide-input" value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)}
          placeholder={t('guide.placeholder')} aria-label={t('guide.placeholder')}
          style={{ flex: 1, minWidth: 0, height: 42, borderRadius: 21, border: '1px solid #cfd9de', padding: '0 14px', fontSize: 15, fontFamily: 'inherit' }} />
        <button type="submit" data-testid="guide-send" disabled={busy || loading || question.trim().length < 2}
          style={{ height: 42, padding: '0 16px', borderRadius: 21, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.6 : 1 }}>
          {t('guide.send')}
        </button>
      </form>
    </div>
  );
}
