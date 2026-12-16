import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';
import BackBar from '../components/BackBar';

/**
 * Kentexa Guide: ask a question, get an answer from the approved feature list only.
 * Not linked from any screen yet; the owner decides where it appears. Answers come from POST /guide/ask.
 */
export default function KentexaGuide({ onNavigate, isLoggedIn }) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);

  const send = async (e) => {
    e?.preventDefault();
    const q = question.trim();
    if (q.length < 2 || busy) return;
    setMessages((m) => [...m, { from: 'user', text: q }]);
    setQuestion('');
    setBusy(true);
    try {
      const r = await api.post('/guide/ask', { question: q });
      setMessages((m) => [...m, { from: 'guide', text: r.data?.text || t('guide.fallback'), answered: !!r.data?.answered }]);
    } catch {
      setMessages((m) => [...m, { from: 'guide', text: t('guide.error'), answered: false }]);
    } finally {
      setBusy(false);
    }
  };

  if (!isLoggedIn) {
    return (
      <div style={{ padding: 16 }}>
        <BackBar title={t('guide.title')} onBack={() => onNavigate('back')} />
        <p style={{ fontSize: 15 }}>{t('guide.login')}</p>
      </div>
    );
  }

  return (
    <div data-testid="guide-page" style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh', background: '#fff' }}>
      <BackBar title={t('guide.title')} onBack={() => onNavigate('back')} />
      <div data-testid="guide-thread" style={{ flex: 1, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' }}>
        {messages.length === 0 && <p data-testid="guide-intro" style={{ color: '#536471', fontSize: 14, margin: 0 }}>{t('guide.intro')}</p>}
        {messages.map((m, i) => (
          <div key={i} data-testid={m.from === 'user' ? 'guide-msg-user' : 'guide-msg-guide'}
            style={{ alignSelf: m.from === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: '9px 12px', borderRadius: 14,
              background: m.from === 'user' ? '#1d4ed8' : '#f1f5f9', color: m.from === 'user' ? '#fff' : '#0f1419',
              fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {m.text}
          </div>
        ))}
        {busy && <span style={{ color: '#536471', fontSize: 13 }}>{t('guide.typing')}</span>}
      </div>
      <form onSubmit={send} style={{ display: 'flex', gap: 8, padding: '10px 16px max(12px, env(safe-area-inset-bottom))', borderTop: '1px solid #eff3f4' }}>
        <input data-testid="guide-input" value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)}
          placeholder={t('guide.placeholder')} aria-label={t('guide.placeholder')}
          style={{ flex: 1, minWidth: 0, height: 42, borderRadius: 21, border: '1px solid #cfd9de', padding: '0 14px', fontSize: 15, fontFamily: 'inherit' }} />
        <button type="submit" data-testid="guide-send" disabled={busy || question.trim().length < 2}
          style={{ height: 42, padding: '0 16px', borderRadius: 21, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.6 : 1 }}>
          {t('guide.send')}
        </button>
      </form>
    </div>
  );
}
