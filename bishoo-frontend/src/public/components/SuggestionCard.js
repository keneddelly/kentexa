import React, { useEffect, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';
const BLUE = '#1d4ed8';

/**
 * One suggestion from the suggestions engine (docs/KENTEXA_SUGGESTIONS_ENGINE.md).
 * Optional and dismissible. Shows nothing when there is no suggestion or on any error.
 */
export default function SuggestionCard({ onNavigate, surface = 'workspace' }) {
  const [suggestion, setSuggestion] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    // Promise.resolve().then keeps a missing or mocked api from breaking the page.
    Promise.resolve().then(() => api.get('/suggestions/me', { params: { surface } }))
      .then((r) => { if (alive) setSuggestion(r?.data?.suggestion || null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [surface]);

  if (!suggestion) return null;

  const dismiss = async () => {
    setBusy(true);
    try {
      await api.post('/suggestions/dismiss', { ruleKey: suggestion.ruleKey, scopeId: suggestion.scopeId });
    } catch (_) { /* hiding locally is enough; the server will catch up next time */ }
    setSuggestion(null);
    setBusy(false);
  };

  const open = () => {
    const { page, params } = suggestion.action;
    onNavigate(page, params);
  };

  return (
    <section data-testid="suggestion-card" aria-label="Pendekezo" style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: 16, margin: '0 0 14px', color: INK, fontFamily: 'inherit' }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: BLUE, marginBottom: 6 }}>Pendekezo kwako</div>
      <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 4 }}>{suggestion.title}</div>
      <div style={{ fontSize: 14, color: MUTED, lineHeight: 1.45, marginBottom: 12 }}>{suggestion.body}</div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" onClick={open} style={{ padding: '10px 16px', borderRadius: 999, border: 'none', background: BLUE, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
          {suggestion.action.label}
        </button>
        <button type="button" onClick={dismiss} disabled={busy} style={{ padding: '10px 16px', borderRadius: 999, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
          Sasa hivi
        </button>
      </div>
    </section>
  );
}
