/**
 * AppPushCard.js — "Washa arifa" card.
 * - variant "float" (default): the small card inside the KenteXa Google Play app (owner 2026-11-10).
 * - variant "banner": a large card at the top of Home for signed-in web users (owner choice 2026-11-27),
 *   shown to every signed-in user, not only returning visitors (owner 2026-12-16), so new accounts see it.
 * The tap asks the browser or phone's own permission. When alerts cannot be turned on, the card says why
 * (iPhone needs the Home Screen app, in-app browsers, blocked permission) and offers a retry for failures.
 * "Baadaye" hides it for 3 days (both variants).
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';
import { enablePushNotifications, getPushNotificationState, detectInstallEnvironment } from '../hooks/usePWA';

const LATER_KEY = 'kx_app_push_later';
const laterRecently = () => {
  try { return Date.now() - Number(localStorage.getItem(LATER_KEY) || 0) < 3 * 86400000; } catch { return false; }
};
const signedIn = () => {
  try { return !!localStorage.getItem('kentexa_user'); } catch { return false; }
};
const environment = () => {
  try { return detectInstallEnvironment() || {}; } catch { return {}; }
};
const onAndroidApp = () => !!environment().androidApp;

// Which message to show for a permission state. '' means show nothing.
const viewFor = (state) => {
  if (state === 'off' || state === 'denied') return state;
  if (state === 'unsupported') {
    const env = environment();
    if (env.inApp) return 'inapp';
    if (env.ios && !env.standalone) return 'ios_home';
  }
  return '';
};
// Result of a tap: the same messages, plus 'unavailable' for a failed attempt that can be retried.
const viewForResult = (result) => {
  if (result === 'enabled') return '';
  if (['denied', 'ios_home', 'inapp', 'unsupported'].includes(result)) return result;
  return 'unavailable';
};

// allowDenied: the Android app can send people to its own settings; on the web a blocked browser cannot be fixed here.
export default function AppPushCard({ allowDenied = true, variant = 'float' } = {}) {
  const { t } = useTranslation();
  const [key, setKey] = useState('');
  const [view, setView] = useState('');
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(laterRecently);
  const banner = variant === 'banner';

  useEffect(() => {
    if (hidden) return undefined;
    if (banner && (!signedIn() || onAndroidApp())) return undefined;
    let live = true;
    Promise.resolve(api.get('/notifications/push/vapid-key')).then((r) => {
      const k = r?.data?.publicKey || '';
      if (!live || !k) return;
      setKey(k);
      getPushNotificationState().then((st) => { if (live) setView(viewFor(st)); }).catch(() => {});
    }).catch(() => {});
    return () => { live = false; };
  }, [hidden, banner]);

  if (hidden || !key || !view || (view === 'denied' && !allowDenied)) return null;
  if (banner && onAndroidApp()) return null;

  const later = () => { try { localStorage.setItem(LATER_KEY, String(Date.now())); } catch { /* storage blocked */ } setHidden(true); };
  const turnOn = async () => {
    setBusy(true);
    try {
      setView(viewForResult(await enablePushNotifications(key)));
    } catch {
      setView('unavailable');
    } finally {
      setBusy(false);
    }
  };

  const message = {
    off: t('push_card.body_off'),
    denied: banner ? t('push_card.body_denied') : t('push_card.body_denied_app'),
    ios_home: t('push_card.body_ios'),
    inapp: t('push_card.body_inapp'),
    unsupported: t('push_card.body_unsupported'),
    unavailable: t('push_card.body_unavailable'),
  }[view];
  const canTry = view === 'off' || view === 'unavailable';
  const buttonLabel = view === 'unavailable' ? t('push_card.retry') : t('push_card.on');

  if (banner) {
    return (
      <div data-testid="app-push-card" data-variant="banner" role="status" style={{
        margin: '12px 16px 4px', padding: 18, borderRadius: 18, background: '#1d4ed8', color: '#fff',
        boxShadow: '0 6px 20px rgba(29,78,216,0.25)', display: 'flex', flexDirection: 'column', gap: 12,
      }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span aria-hidden="true" style={{ fontSize: 30 }}>🔔</span>
          <strong style={{ fontSize: 18, lineHeight: 1.3 }}>{t('push_card.title')}</strong>
        </div>
        <span style={{ fontSize: 15, lineHeight: 1.5, opacity: 0.95 }}>{message}</span>
        <div style={{ display: 'flex', gap: 10 }}>
          {canTry && (
            <button type="button" data-testid={view === 'unavailable' ? 'app-push-retry' : 'app-push-on'} disabled={busy} onClick={turnOn}
              style={{ minHeight: 44, padding: '0 20px', borderRadius: 22, border: 'none', background: '#fff', color: '#1d4ed8', fontWeight: 800, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}>
              {buttonLabel}
            </button>
          )}
          <button type="button" data-testid="app-push-later" onClick={later}
            style={{ minHeight: 44, padding: '0 18px', borderRadius: 22, border: '1px solid rgba(255,255,255,0.6)', background: 'transparent', color: '#fff', fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}>
            {t('push_card.later')}
          </button>
        </div>
      </div>
    );
  }

  // Float variant: a centered popup over a dimmed backdrop (owner 2026-11-29: centered, not below the page).
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 16, background: 'rgba(15,23,42,0.45)',
    }}>
    <div data-testid="app-push-card" role="status" style={{
      width: '100%', maxWidth: 360,
      background: '#0f172a', color: '#fff', borderRadius: 16, padding: 18, boxShadow: '0 12px 40px rgba(0,0,0,0.3)',
      display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <strong style={{ fontSize: 14 }}>{t('push_card.title')}</strong>
      <span style={{ fontSize: 13, opacity: 0.85, lineHeight: 1.45 }}>{message}</span>
      <div style={{ display: 'flex', gap: 8 }}>
        {canTry && (
          <button type="button" data-testid={view === 'unavailable' ? 'app-push-retry' : 'app-push-on'} disabled={busy} onClick={turnOn}
            style={{ height: 36, padding: '0 16px', borderRadius: 18, border: 'none', background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
            {buttonLabel}
          </button>
        )}
        <button type="button" data-testid="app-push-later" onClick={later}
          style={{ height: 36, padding: '0 14px', borderRadius: 18, border: '1px solid rgba(255,255,255,0.35)', background: 'transparent', color: '#fff', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
          {t('push_card.later')}
        </button>
      </div>
    </div>
    </div>
  );
}
