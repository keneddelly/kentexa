import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';
import BackBar from '../components/BackBar';

function EsterChatAvatar({ size = 40 }) {
  return (
    <svg aria-label="Ester" role="img" width={size} height={size} viewBox="0 0 48 48"
      style={{ display: 'block', flex: '0 0 auto', borderRadius: '50%' }}>
      <defs>
        <linearGradient id="ester-chat-avatar-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#eaf2ff" />
          <stop offset="100%" stopColor="#c9dcff" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="24" fill="url(#ester-chat-avatar-bg)" />
      <path d="M9 46c.8-8.8 6.8-13.5 15-13.5S38.2 37.2 39 46" fill="#244b91" />
      <path d="M12 23c0-10.4 4.9-16.3 12-16.3S36 12.6 36 23v8.2c-2.6 4.3-7.2 6.5-12 6.5s-9.4-2.2-12-6.5z" fill="#202b43" />
      <path d="M16 20.2c0-6.1 3.2-9.8 8-9.8s8 3.7 8 9.8v5.1c0 6-3.6 10.1-8 10.1s-8-4.1-8-10.1z" fill="#b97859" />
      <path d="M13.8 22.2c.1-9.5 4.3-15.2 10.2-15.2 6.7 0 10.4 5.7 10.3 15.2-2.1-1.2-3.7-3.8-4.4-6.4-3.3 2.6-8.6 4.1-15.4 3.7z" fill="#202b43" />
      <path d="M18.5 25.2h.1m10.8 0h.1" stroke="#3d2928" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M21 30c1.8 1.4 4.2 1.4 6 0" fill="none" stroke="#8f4d45" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M19 35.2c1.5 1.1 3.2 1.6 5 1.6s3.5-.5 5-1.6l5.4 3.2L38 48H10l3.6-9.6z" fill="#fff" />
      <path d="M21 36.4 24 40l3-3.6" fill="none" stroke="#d8e5ff" strokeWidth="1.5" />
    </svg>
  );
}

/** Private, persistent support thread with Ester. Answers use the approved feature knowledge base. */
export default function KentexaGuide({ onNavigate, isLoggedIn, floating = false, onClose, welcomeMessage = '' }) {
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
          recommendations: m.metadata?.recommendations || [],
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
        recommendations: r.data?.recommendations || [],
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
    <div data-testid="guide-page" style={{
      display: 'flex', flexDirection: 'column', width: '100%', height: floating ? '100%' : '100dvh',
      minHeight: 0, overflow: 'hidden', background: '#fff', borderRadius: floating ? 18 : 0,
    }}>
      {floating ? (
        <div style={{
          display: 'flex', flex: '0 0 auto', alignItems: 'center', gap: 10,
          padding: 'calc(12px + env(safe-area-inset-top)) 14px 12px', borderBottom: '1px solid #e8edf2', background: '#fff',
        }}>
          <EsterChatAvatar size={42} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, color: '#0f1419' }}>Ester</div>
            <div style={{ fontSize: 12, color: '#64748b' }}>Kentexa customer care</div>
          </div>
          <button type="button" aria-label="Funga Ester" onClick={onClose} style={{
            width: 36, height: 36, border: 0, borderRadius: '50%', background: '#f1f5f9',
            color: '#475569', fontSize: 22, cursor: 'pointer', padding: 0,
          }}>×</button>
        </div>
      ) : <BackBar title="Ester" onBack={() => onNavigate('back')} />}
      {!floating && <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 16px 8px' }}>
        <button type="button" data-testid="guide-reminder-preference" onClick={toggleReminders} disabled={preferenceBusy}
          style={{ border: 'none', background: 'transparent', color: '#536471', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>
          {remindersEnabled ? 'Sitaki vikumbusho vya Ester' : 'Washa vikumbusho vya Ester'}
        </button>
      </div>}
      {!floating && <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 16px 8px' }}>
        <button type="button" data-testid="guide-personalization-preference" onClick={togglePersonalization} disabled={preferenceBusy}
          style={{ border: 'none', background: 'transparent', color: '#536471', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>
          {personalizedEnabled ? 'Zima mapendekezo binafsi' : 'Washa mapendekezo binafsi'}
        </button>
      </div>}
      <div data-testid="guide-thread" aria-live="polite" style={{
        flex: '1 1 0', minHeight: 0, minWidth: 0, padding: '12px 14px',
        display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto',
        overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch',
      }}>
        {loading && <span role="status" style={{ color: '#536471', fontSize: 13 }}>Inapakia mazungumzo...</span>}
        {!loading && messages.length === 0 && <p data-testid="guide-intro" style={{ color: '#536471', fontSize: 14, margin: 0 }}>{welcomeMessage || t('guide.intro')}</p>}
        {messages.map((m, i) => (
          <div key={i} data-testid={m.from === 'user' ? 'guide-msg-user' : 'guide-msg-guide'}
            style={{ alignSelf: m.from === 'user' ? 'flex-end' : 'flex-start', maxWidth: '92%', padding: '9px 12px', borderRadius: 14,
              background: m.from === 'user' ? '#1d4ed8' : '#f1f5f9', color: m.from === 'user' ? '#fff' : '#0f1419',
              fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {m.title && <div style={{ fontWeight: 800, marginBottom: 5 }}>{m.title}</div>}
            {m.text}
            {Array.isArray(m.recommendations) && m.recommendations.length > 0 && (
              <div data-testid="guide-recommendations" style={{ display: 'grid', gap: 10, marginTop: 10, width: 'min(100%, 340px)' }}>
                {m.recommendations.map((item) => (
                  <div key={`${item.type}-${item.id}`} data-testid="guide-recommendation-card" style={{ border: '1px solid #dbe3ea', borderRadius: 12, overflow: 'hidden', background: '#fff', color: '#0f1419' }}>
                    {item.imageUrl && <img src={item.imageUrl} alt={item.title} loading="lazy" style={{ width: '100%', maxHeight: 170, objectFit: 'cover', display: 'block' }} />}
                    <div style={{ padding: 10 }}>
                      <div style={{ fontWeight: 800 }}>{item.title}</div>
                      {item.price != null && <div style={{ fontWeight: 700, marginTop: 4 }}>TZS {Number(item.price).toLocaleString('en-US')}</div>}
                      {item.sellerName && <div style={{ color: '#536471', fontSize: 12, marginTop: 3 }}>{item.sellerName}</div>}
                      {item.location && <div style={{ color: '#536471', fontSize: 12 }}>{item.location}</div>}
                      <div style={{ fontSize: 13, lineHeight: 1.4, marginTop: 7 }}>{item.why}</div>
                      {Array.isArray(item.facts) && item.facts.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, lineHeight: 1.4 }}>{item.facts.map((fact, index) => <li key={index}>{fact}</li>)}</ul>}
                      <button type="button" data-testid="guide-recommendation-open" onClick={() => onNavigate(item.destination)} style={{ display: 'block', marginTop: 10, minHeight: 36, padding: '0 13px', border: 'none', borderRadius: 18, background: '#1d4ed8', color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>{item.viewLabel || 'View listing'}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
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
      <form onSubmit={send} style={{
        display: 'flex', flex: '0 0 auto', alignItems: 'center', gap: 8,
        padding: '10px 12px max(12px, env(safe-area-inset-bottom))',
        borderTop: '1px solid #eff3f4', background: '#fff', position: 'relative', zIndex: 2,
      }}>
        <input data-testid="guide-input" value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)}
          placeholder={t('guide.placeholder')} aria-label={t('guide.placeholder')}
          style={{
            flex: '1 1 0', minWidth: 0, height: 44, borderRadius: 22,
            border: '1px solid #cfd9de', padding: '0 14px', fontSize: 15, fontFamily: 'inherit',
          }} />
        <button type="submit" data-testid="guide-send" disabled={busy || loading || question.trim().length < 2}
          style={{
            flex: '0 0 auto', minWidth: 72, height: 44, padding: '0 14px',
            borderRadius: 22, border: 'none', background: '#1d4ed8', color: '#fff',
            fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit',
            opacity: busy ? 0.6 : 1,
          }}>
          {t('guide.send')}
        </button>
      </form>
    </div>
  );
}
