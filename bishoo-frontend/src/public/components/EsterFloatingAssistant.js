import React, { Suspense, useEffect, useMemo, useState } from 'react';

const EsterChat = React.lazy(() => import('../pages/KentexaGuide'));

function EsterAvatar({ size = 42 }) {
  return (
    <svg
      aria-label="Ester"
      role="img"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      style={{ display: 'block', flex: '0 0 auto', borderRadius: '50%' }}
    >
      <defs>
        <linearGradient id="ester-avatar-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#eaf2ff" />
          <stop offset="100%" stopColor="#c9dcff" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="24" fill="url(#ester-avatar-bg)" />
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

function firstNameOf(user) {
  const value = user?.firstName || user?.displayName || user?.fullName || user?.name || '';
  return String(value).trim().split(' ').filter(Boolean)[0] || '';
}

function greetingFor(user) {
  const name = firstNameOf(user);
  return name
    ? `Mambo ${name}! Mimi naitwa Ester. Naweza kukusaidia kitu?`
    : 'Mambo! Mimi naitwa Ester. Naweza kukusaidia kitu?';
}

export default function EsterFloatingAssistant({ currentUser, onNavigate, hidden = false }) {
  const [open, setOpen] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);
  const memberId = currentUser?.id;
  const welcomeMessage = useMemo(() => greetingFor(currentUser), [currentUser]);

  useEffect(() => {
    if (!memberId || hidden) return;
    try {
      const key = `kentexa_ester_greeted_${memberId}`;
      if (!window.localStorage.getItem(key)) {
        setShowWelcome(true);
        window.localStorage.setItem(key, '1');
      }
    } catch {
      setShowWelcome(false);
    }
  }, [memberId, hidden]);

  if (hidden || !memberId) return null;

  return (
    <>
      {showWelcome && !open && (
        <div data-testid="ester-welcome-preview" style={{
          position: 'fixed', right: 16, bottom: 'calc(152px + env(safe-area-inset-bottom))',
          zIndex: 1501, width: 'min(300px, calc(100vw - 32px))',
          padding: '12px 14px', borderRadius: 16, background: '#fff', color: '#0f1419',
          boxShadow: '0 8px 28px rgba(15,23,42,0.18)', border: '1px solid #e2e8f0',
          display: 'flex', alignItems: 'center', gap: 10,
        }}>
          <EsterAvatar size={38} />
          <button type="button" onClick={() => setOpen(true)} style={{
            flex: 1, border: 0, padding: 0, textAlign: 'left', background: 'transparent',
            color: 'inherit', font: 'inherit', fontSize: 14, lineHeight: 1.45, cursor: 'pointer',
          }}>{welcomeMessage}</button>
          <button type="button" aria-label="Funga salamu" onClick={() => setShowWelcome(false)} style={{
            border: 0, background: 'transparent', color: '#64748b', fontSize: 18, cursor: 'pointer', padding: '0 2px',
          }}>×</button>
        </div>
      )}
      {open && (
        <>
          <style>{'@supports (height: 100dvh) { [data-testid="ester-floating-panel"] { height: 100dvh !important; max-height: 100dvh !important; } }'}</style>
          <div data-testid="ester-floating-panel" role="dialog" aria-modal="true" aria-label="Ester customer care" style={{
            position: 'fixed', zIndex: 20000, top: 0, right: 0, bottom: 0, left: 0,
            width: '100vw', height: '100vh', maxHeight: '100vh', minHeight: 0,
            boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
            background: '#fff', borderRadius: 0, overflow: 'hidden',
          }}>
          <Suspense fallback={<div style={{ padding: 20, color: '#64748b' }}>Ester...</div>}>
            <EsterChat
              floating
              isLoggedIn
              onNavigate={(...args) => { setOpen(false); setShowWelcome(false); onNavigate(...args); }}
              onClose={() => { setOpen(false); setShowWelcome(false); }}
              welcomeMessage={showWelcome ? welcomeMessage : ''}
            />
          </Suspense>
          </div>
        </>
      )}
      {!open && (
        <button type="button" data-testid="ester-floating-button" aria-label="Ongea na Ester"
          onClick={() => setOpen(true)}
          style={{
            position: 'fixed', right: 16, bottom: 'calc(84px + env(safe-area-inset-bottom))',
            zIndex: 1503, width: 60, height: 60, padding: 0,
            borderRadius: '50%', border: '3px solid #fff', background: '#fff',
            boxShadow: '0 5px 20px rgba(15,23,42,0.28)',
            display: 'grid', placeItems: 'center', cursor: 'pointer',
            touchAction: 'manipulation',
          }}>
          <EsterAvatar size={54} />
        </button>
      )}
    </>
  );
}
