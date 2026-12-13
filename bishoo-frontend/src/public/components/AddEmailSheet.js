/**
 * AddEmailSheet — ask a signed-in person for an email, with a one-time code (owner approved 2026-12-13).
 * Uses POST /auth/email/start and /auth/email/confirm. "Sio sasa" snoozes the prompt for 7 days.
 */
import React, { useState } from 'react';
import api from '../../api/api';
import { snoozeEmailPrompt } from '../utils/emailPrompt';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#cfd9de';
const BLUE = '#1d4ed8';

const message = (e, fallback) => {
  const m = e?.response?.data?.message;
  return (Array.isArray(m) ? m.join(', ') : m) || fallback;
};

export default function AddEmailSheet({ onClose, onDone }) {
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [ticket, setTicket] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const later = () => { snoozeEmailPrompt(); onClose?.(); };

  const sendCode = async (e) => {
    e?.preventDefault?.();
    setBusy(true); setError('');
    try {
      const res = await api.post('/auth/email/start', { email: email.trim() });
      setTicket(res.data.ticket);
      setStep('code');
    } catch (err) {
      setError(message(err, 'Imeshindikana kutuma msimbo. Jaribu tena.'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (e) => {
    e?.preventDefault?.();
    setBusy(true); setError('');
    try {
      const res = await api.post('/auth/email/confirm', { ticket, otp: code.trim() });
      onDone?.(res.data.user);
    } catch (err) {
      setError(message(err, 'Msimbo si sahihi. Jaribu tena.'));
    } finally {
      setBusy(false);
    }
  };

  const field = { width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 12, border: `1px solid ${LINE}`, fontSize: 16, color: INK };
  const button = { width: '100%', padding: '13px 16px', borderRadius: 999, border: 'none', background: BLUE, color: '#fff', fontSize: 16, fontWeight: 700, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1 };

  return (
    <div data-testid="add-email-sheet" style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(15,23,42,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', width: '100%', maxWidth: 420, borderRadius: 20, padding: '24px 22px', boxSizing: 'border-box', color: INK }}>
        <div style={{ fontSize: 34, marginBottom: 6 }}>✉️</div>
        <h2 style={{ margin: '0 0 8px', fontSize: 21, fontWeight: 800 }}>Weka barua pepe yako</h2>
        <p style={{ margin: '0 0 16px', color: MUTED, fontSize: 15, lineHeight: 1.5 }}>
          Tutakutumia barua pepe kwa taarifa mpya: ujumbe, majibu, maoni na wafuasi wapya. Ni bure.
        </p>

        {step === 'email' ? (
          <form onSubmit={sendCode}>
            <input type="email" required placeholder="jina@mfano.com" value={email} onChange={(e) => setEmail(e.target.value)} style={field} data-testid="add-email-input" />
            {error && <div role="alert" style={{ color: '#b91c1c', fontSize: 14, marginTop: 10 }}>{error}</div>}
            <div style={{ marginTop: 16 }}><button type="submit" disabled={busy} style={button} data-testid="add-email-send">Tuma msimbo</button></div>
          </form>
        ) : (
          <form onSubmit={confirm}>
            <p style={{ margin: '0 0 10px', color: MUTED, fontSize: 14 }}>Weka msimbo tuliotuma kwenye {email}.</p>
            <input inputMode="numeric" autoComplete="one-time-code" placeholder="Msimbo" value={code} onChange={(e) => setCode(e.target.value)} style={field} data-testid="add-email-code" />
            {error && <div role="alert" style={{ color: '#b91c1c', fontSize: 14, marginTop: 10 }}>{error}</div>}
            <div style={{ marginTop: 16 }}><button type="submit" disabled={busy} style={button} data-testid="add-email-confirm">Thibitisha</button></div>
          </form>
        )}

        <div style={{ textAlign: 'center', marginTop: 14 }}>
          <button type="button" onClick={later} style={{ background: 'none', border: 'none', color: MUTED, fontSize: 14, cursor: 'pointer' }} data-testid="add-email-later">Sio sasa</button>
        </div>
      </div>
    </div>
  );
}
