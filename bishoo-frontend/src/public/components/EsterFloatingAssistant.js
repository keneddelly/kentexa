import React, { Suspense, useEffect, useMemo, useState } from 'react';

const EsterChat = React.lazy(() => import('../pages/KentexaGuide'));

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
          position: 'fixed', right: 16, bottom: 148, zIndex: 1301, width: 'min(300px, calc(100vw - 32px))',
          padding: '12px 14px', borderRadius: 16, background: '#fff', color: '#0f1419',
          boxShadow: '0 8px 28px rgba(15,23,42,0.18)', border: '1px solid #e2e8f0',
          display: 'flex', alignItems: 'flex-start', gap: 8,
        }}>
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
        <div data-testid="ester-floating-panel" style={{
          position: 'fixed', zIndex: 1302, right: 12, bottom: 84,
          width: 'min(390px, calc(100vw - 24px))',
          height: 'min(600px, calc(100dvh - 104px))',
          minHeight: 320, background: '#fff', borderRadius: 18,
          boxShadow: '0 14px 48px rgba(15,23,42,0.24)', overflow: 'hidden',
          border: '1px solid #e2e8f0',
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
      )}
      <button type="button" data-testid="ester-floating-button" aria-label="Ongea na Ester"
        onClick={() => setOpen((value) => !value)}
        style={{
          position: 'fixed', right: 16, bottom: 88, zIndex: 1303,
          width: 56, height: 56, borderRadius: '50%', border: '3px solid #fff',
          background: '#1d4ed8', color: '#fff', boxShadow: '0 5px 18px rgba(15,23,42,0.28)',
          display: 'grid', placeItems: 'center', fontSize: 22, fontWeight: 900,
          cursor: 'pointer', fontFamily: 'inherit',
        }}>E</button>
    </>
  );
}
