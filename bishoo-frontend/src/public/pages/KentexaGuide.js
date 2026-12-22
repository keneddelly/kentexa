import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';
import BackBar from '../components/BackBar';
import EsterAvatar from '../components/EsterAvatar';

// Render the small Markdown subset Ester uses without injecting HTML.
function renderMessageText(value) {
  const parts = String(value || '').split(/(\\*\\*[^*]+\\*\\*|\\*[^*]+\\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
    return part;
  });
}

/** Private, persistent support thread with Ester. Answers use the approved feature knowledge base. */
/** Render the small Markdown subset Ester uses without injecting HTML. */
function renderMessageText(value) {
  const text = String(value || '');
  return text.split(/(\\*\\*[^*]+\\*\\*)/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    return part;
  });
}

export default function KentexaGuide({ onNavigate, isLoggedIn, floating = false, onClose, welcomeMessage = '' }) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [preferenceBusy, setPreferenceBusy] = useState(false);
  const [personalizedEnabled, setPersonalizedEnabled] = useState(true);
  const [nearBottom, setNearBottom] = useState(true);
  const threadRef = useRef(null);
  const nearBottomRef = useRef(true);

  useEffect(() => {
    const node = threadRef.current;
    if (!node || !nearBottomRef.current) return;
    if (typeof node.scrollTo === 'function') node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' });
    else node.scrollTop = node.scrollHeight;
  }, [messages, busy, loading]);

  const handleThreadScroll = () => {
    const node = threadRef.current;
    if (!node) return;
    const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 90;
    nearBottomRef.current = atBottom;
    setNearBottom(atBottom);
  };

  const scrollToLatest = () => {
    const node = threadRef.current;
    if (!node) return;
    nearBottomRef.current = true;
    setNearBottom(true);
    if (typeof node.scrollTo === 'function') node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' });
    else node.scrollTop = node.scrollHeight;
  };

  const clearConversation = async () => {
    if (busy || !window.confirm('Futa mazungumzo yote ya Ester? Huwezi kuyarejesha.')) return;
    try {
      await api.delete('/guide/thread');
      setMessages([]);
      nearBottomRef.current = true;
      setNearBottom(true);
    } catch {
      setMessages((m) => [...m, { from: 'guide', text: t('guide.error'), answered: false }]);
    }
  };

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
          <EsterAvatar size={42} />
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
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 14px 7px' }}>
        <button type="button" data-testid="guide-clear-thread" onClick={clearConversation} disabled={busy}
          style={{ border: 0, background: 'transparent', color: '#b91c1c', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>
          Futa mazungumzo
        </button>
      </div>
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
      <div ref={threadRef} onScroll={handleThreadScroll} data-testid="guide-thread" aria-live="polite" style={{
        flex: '1 1 0', minHeight: 0, minWidth: 0, padding: '12px 14px',
        display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto',
        overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch',
      }}>
        {loading && <span role="status" style={{ color: '#536471', fontSize: 13 }}>Inapakia mazungumzo...</span>}
        {!loading && messages.length === 0 && <p data-testid="guide-intro" style={{ color: '#536471', fontSize: 14, margin: 0 }}>{welcomeMessage || t('guide.intro')}</p>}
        {messages.map((m, i) => (
          <div key={i} style={{
            display: 'flex', alignItems: 'flex-end', gap: 7,
            alignSelf: m.from === 'user' ? 'flex-end' : 'flex-start',
            maxWidth: '100%', minWidth: 0,
          }}>
            {m.from !== 'user' && <EsterAvatar size={30} />}
            <div data-testid={m.from === 'user' ? 'guide-msg-user' : 'guide-msg-guide'}
              style={{ maxWidth: '92%', minWidth: 0, padding: '9px 12px', borderRadius: 14,
                background: m.from === 'user' ? '#1d4ed8' : '#f1f5f9', color: m.from === 'user' ? '#fff' : '#0f1419',
                fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {m.title && <div style={{ fontWeight: 800, marginBottom: 5 }}>{m.title}</div>}
            {renderMessageText(m.text)}
            {Array.isArray(m.recommendations) && m.recommendations.length > 0 && (
              <div data-testid="guide-recommendations" style={{ display: 'grid', gap: 10, marginTop: 10, width: 'min(100%, 340px)' }}>
                {m.recommendations.map((item) => (
                  <div key={`${item.type}-${item.id}`} data-testid="guide-recommendation-card" style={{ border: '1px solid #dbe3ea', borderRadius: 12, overflow: 'hidden', background: '#fff', color: '#0f1419' }}>
                    {item.imageUrl && <img src={item.imageUrl} alt={item.title} loading="lazy" style={{ width: '100%', maxHeight: 170, objectFit: 'cover', display: 'block' }} />}
                    <div style={{ padding: 10 }}>
                      <div style={{ fontWeight: 800 }}>{item.title}</div>
                      {item.price != null && <div style={{ fontWeight: 700, marginTop: 4 }}>TZS {Number(item.price).toLocaleString('en-US')}</div>}
                      {item.sellerName && <div style={{ color: '#536471', fontSize: 12, marginTop: 3 }}>{item.sellerName}</div>}
                      {item.sellerDestination && <button type="button" data-testid="guide-recommendation-store" onClick={() => onNavigate(item.sellerDestination, item.sellerCommerceProfileId ? { commerceProfileId: item.sellerCommerceProfileId } : null)} style={{ display: 'inline-block', marginTop: 5, minHeight: 32, padding: '0 11px', border: '1px solid #1d4ed8', borderRadius: 16, background: '#fff', color: '#1d4ed8', fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>{item.sellerViewLabel || 'Visit Store'}</button>}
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
          </div>
        ))}
        {busy && <span style={{ color: '#536471', fontSize: 13 }}>{t('guide.typing')}</span>}
        {!nearBottom && (
          <button type="button" data-testid="guide-scroll-latest" onClick={scrollToLatest}
            style={{ position: 'sticky', alignSelf: 'center', bottom: 8, zIndex: 3, border: 0, borderRadius: 20,
              padding: '9px 15px', background: '#1d4ed8', color: '#fff', fontSize: 13, fontWeight: 700,
              boxShadow: '0 3px 12px rgba(15,23,42,.2)', cursor: 'pointer' }}>
            ↓ Ujumbe wa mwisho
          </button>
        )}
      </div>
      <form onSubmit={send} style={{
        display: 'flex', flex: '0 0 auto', alignItems: 'center', gap: 8,
        padding: '10px 12px calc(12px + env(safe-area-inset-bottom, 0px))',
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
