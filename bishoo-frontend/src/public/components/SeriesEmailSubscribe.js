import React, { useEffect, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const BLUE = '#1d4ed8';
const snoozeKey = (id) => `kx_series_email_dismissed_${id}`;
const subscribedKey = (id) => `kx_series_email_subscribed_${id}`;
const DAY = 24 * 60 * 60 * 1000;

/** Optional email-only subscription; separate from account email verification and series follow. */
export default function SeriesEmailSubscribe({ seriesId, episodePostId, seriesTitle }) {
  const [visible, setVisible] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!seriesId) return undefined;
    try {
      if (localStorage.getItem(subscribedKey(seriesId))) return undefined;
      const until = Number(localStorage.getItem(snoozeKey(seriesId)) || 0);
      if (until > Date.now()) return undefined;
    } catch { /* storage may be unavailable; still allow the prompt */ }
    const timer = window.setTimeout(() => setVisible(true), 9000);
    return () => window.clearTimeout(timer);
  }, [seriesId]);

  const dismiss = () => {
    try { localStorage.setItem(snoozeKey(seriesId), String(Date.now() + 14 * DAY)); } catch { /* optional */ }
    setVisible(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await api.post(`/series/${seriesId}/email-subscriptions`, {
        email: email.trim(),
        ...(episodePostId ? { episodePostId } : {}),
      });
      try { localStorage.setItem(subscribedKey(seriesId), '1'); } catch { /* optional */ }
      setSuccess(true);
    } catch (err) {
      const message = err?.response?.data?.message;
      setError(Array.isArray(message) ? message.join(', ') : (message || 'Imeshindikana kuhifadhi barua pepe. Jaribu tena.'));
    } finally { setBusy(false); }
  };

  if (!visible) return null;
  return (
    <aside data-testid="series-email-popup" aria-label="Taarifa za sehemu mpya"
      style={{ position: 'fixed', zIndex: 9000, right: 16, bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
        width: 'min(420px, calc(100vw - 32px))', boxSizing: 'border-box', padding: 18, borderRadius: 16,
        background: '#fff', color: INK, border: '1px solid #dbe4f3', boxShadow: '0 12px 40px rgba(15,20,25,0.2)' }}>
      <button type="button" onClick={dismiss} aria-label="Funga"
        style={{ position: 'absolute', top: 8, right: 10, border: 0, background: 'transparent', color: MUTED, fontSize: 22, cursor: 'pointer' }}>×</button>
      {success ? (
        <>
          <b style={{ display: 'block', paddingRight: 24, fontSize: 17 }}>Asante! Umejiunga.</b>
          <p style={{ margin: '7px 0 12px', color: MUTED, fontSize: 14, lineHeight: 1.45 }}>Tutakutumia taarifa kwa barua pepe sehemu mpya ikichapishwa.</p>
          <button type="button" onClick={() => setVisible(false)} style={{ border: 0, borderRadius: 20, padding: '9px 16px', background: INK, color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Sawa</button>
        </>
      ) : (
        <>
          <b style={{ display: 'block', paddingRight: 24, fontSize: 17 }}>Usikose sehemu mpya</b>
          <p style={{ margin: '7px 0 12px', color: MUTED, fontSize: 14, lineHeight: 1.45 }}>
            Pata taarifa kwa barua pepe {seriesTitle ? `mfululizo wa “${seriesTitle}”` : 'mfululizo huu'} unapoendelea. Ni bure.
          </p>
          <form onSubmit={submit}>
            <label htmlFor={`series-email-${seriesId}`} style={{ display: 'block', marginBottom: 5, fontSize: 13, fontWeight: 700 }}>Barua pepe</label>
            <input id={`series-email-${seriesId}`} data-testid="series-email-input" type="email" required maxLength={254}
              autoComplete="email" placeholder="jina@mfano.com" value={email} onChange={(e) => setEmail(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 10, border: '1px solid #cfd9de', fontSize: 16 }} />
            {error && <div role="alert" style={{ color: '#b91c1c', fontSize: 13, marginTop: 7 }}>{error}</div>}
            <button type="submit" disabled={busy} data-testid="series-email-submit"
              style={{ width: '100%', marginTop: 10, border: 0, borderRadius: 22, padding: '11px 14px', background: BLUE, color: '#fff', fontSize: 15, fontWeight: 700, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.65 : 1 }}>
              {busy ? 'Inahifadhi...' : 'Nitumie taarifa'}
            </button>
          </form>
          <button type="button" onClick={dismiss} style={{ display: 'block', margin: '9px auto 0', border: 0, background: 'transparent', color: MUTED, fontSize: 13, cursor: 'pointer' }}>Sio sasa</button>
        </>
      )}
    </aside>
  );
}
