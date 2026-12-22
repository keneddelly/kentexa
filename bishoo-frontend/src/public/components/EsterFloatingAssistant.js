import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import EsterAvatar from './EsterAvatar';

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
  const isLoggedIn = Boolean(memberId);
  const welcomeMessage = useMemo(() => greetingFor(currentUser), [currentUser]);

  useEffect(() => {
    if (!isLoggedIn || hidden) return;
    try {
      const key = `kentexa_ester_greeted_${memberId}`;
      if (!window.localStorage.getItem(key)) {
        setShowWelcome(true);
        window.localStorage.setItem(key, '1');
      }
    } catch {
      setShowWelcome(false);
    }
  }, [memberId, isLoggedIn, hidden]);

  if (hidden) return null;

  const openEster = () => {
    if (!isLoggedIn) {
      // Reuse Kentexa's existing post-auth destination mechanism. Login and
      // registration both return the visitor directly to Ester after account setup.
      try {
        window.localStorage.setItem('kentexa_after_login', 'KentexaGuide');
      } catch { /* navigation still takes the visitor to sign in */ }
      onNavigate('PublicLogin');
      return;
    }
    setOpen(true);
  };

  return createPortal((
    <>
      {isLoggedIn && showWelcome && !open && (
        <div data-testid="ester-welcome-preview" style={{
          position: 'fixed', right: 16, bottom: 'calc(152px + env(safe-area-inset-bottom))',
          zIndex: 1501, width: 'min(300px, calc(100vw - 32px))',
          padding: '12px 14px', borderRadius: 16, background: '#fff', color: '#0f1419',
          boxShadow: '0 8px 28px rgba(15,23,42,0.18)', border: '1px solid #e2e8f0',
          display: 'flex', alignItems: 'center', gap: 10,
        }}>
          <EsterAvatar size={38} />
          <button type="button" onClick={openEster} style={{
            flex: 1, border: 0, padding: 0, textAlign: 'left', background: 'transparent',
            color: 'inherit', font: 'inherit', fontSize: 14, lineHeight: 1.45, cursor: 'pointer',
          }}>{welcomeMessage}</button>
          <button type="button" aria-label="Funga salamu" onClick={() => setShowWelcome(false)} style={{
            border: 0, background: 'transparent', color: '#64748b', fontSize: 18, cursor: 'pointer', padding: '0 2px',
          }}>×</button>
        </div>
      )}
      {open && isLoggedIn && (
        <div data-testid="ester-floating-panel" role="dialog" aria-modal="true" aria-label="Ester customer care" style={{
          position: 'fixed', zIndex: 20000, inset: 0,
          width: '100vw', height: '100vh', minHeight: '100dvh', maxHeight: '100dvh',
          display: 'flex', flexDirection: 'column',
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
      )}
      {!open && (
        <button type="button" data-testid="ester-floating-button" aria-label="Ongea na Ester"
          onClick={openEster}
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
  ), document.body);
}
