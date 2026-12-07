import React, { useEffect, useRef, useState } from 'react';
import { isReturningVisitor } from '../../utils/visits';

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.app.bishoo';
const SESSION_KEY = 'kentexa_native_app_promo_seen';
// Owner 2026-12-07: a small banner, not a popup, from the second visit; "later" closes it for good.
const DISMISSED_KEY = 'kx_promo_dismissed';

const isEligiblePublicPage = (page) => {
  if (typeof page !== 'string') return false;
  if (/^(PublicLogin|Register|Checkout|GuestCheckout|POS|TeamPOS|Onboarding|AddProfilePhoto|CompleteAccount|Welcome|SellerCheckout)(-|$)/.test(page)) return false;
  if (/^(Admin|Dashboard|Products|Classifieds|Users|Orders|Payments|Sellers|Businesses|Agents|SuperAgents|Disputes|Payouts|Invoices|Reports|ContactMessages|Announcements|Analytics|Profile|IdentityVerifications|OfficialProducts|VanOperations|HubAdmin|TransportAdmin|AdminShipments|AdminData)/.test(page)) return false;
  if (/^(MyProfile|EditPublicProfile|PayoutSettings|InviteFriends|Activity|RoleActivation|SellerDashboard|BusinessDashboard|MyBusinesses|BusinessIntegrations|Workspace|SellerCustomers|SellerPayouts|SellerAnalytics|SellerTeam|SellerProducts|SellerClassifieds|SellerOrders|SellerInvoices|SellerShipping|SellerInbox|AgentDashboard|AgentEarnings|AgentScorecard|SuperAgentDashboard|SuperAgentParcel|SuperAgentSettings|DispatcherManifest|HubReceive|BatchHandoff|OfflineIntercityOrder|SellerShipment|SendShipment|MyShipments|BuyerParcelAction|StoreSettings|TransportProviderDashboard|TransportProviderSettings|MyServices|PostService|MyAdvertising|MyQuoteRequests|QuoteInbox|MyBrands|BrandDashboard|BrandCatalog|MyWarranties|MyResales|UzaTena|SellerWarrantyClaims|HotelKitchen|HotelMenuManager|FoodOrder)/.test(page)) return false;
  return true;
};

export default function AndroidAppPromo({ languagePickerOpen, page }) {
  const [visible, setVisible] = useState(false);
  const pageRef = useRef(page);
  const startedRef = useRef(false);
  pageRef.current = page;

  useEffect(() => {
    if (languagePickerOpen || startedRef.current || sessionStorage.getItem(SESSION_KEY)) return undefined;
    if (!isReturningVisitor()) return undefined;
    try { if (localStorage.getItem(DISMISSED_KEY) === '1') return undefined; } catch { /* storage blocked */ }
    startedRef.current = true;

    const ua = navigator.userAgent || '';
    const isAndroidChrome = /Android/i.test(ua) && /Chrome\//i.test(ua) &&
      !/EdgA|OPR|SamsungBrowser|Firefox|CriOS/i.test(ua);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    const openedFromNativeApp = /[?&]source=android\b/.test(window.location.search || '') ||
      String(document.referrer || '').startsWith('android-app://com.app.bishoo') ||
      sessionStorage.getItem('kx_android_app') === '1';

    if (!isAndroidChrome || isStandalone || openedFromNativeApp) return undefined;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled || !isEligiblePublicPage(pageRef.current)) return;

      // Best-effort only. Chrome needs a verified Digital Asset Links association
      // before this API can reliably report the installed native Play app.
      if (typeof navigator.getInstalledRelatedApps === 'function') {
        try {
          const apps = await navigator.getInstalledRelatedApps();
          if (cancelled || apps.some(app => app.id === 'com.app.bishoo')) return;
        } catch (_) { /* Continue with the promotion when the browser check is unavailable. */ }
      }

      if (cancelled || sessionStorage.getItem(SESSION_KEY)) return;
      sessionStorage.setItem(SESSION_KEY, '1');
      setVisible(true);
    }, 10000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [languagePickerOpen]);

  if (!visible) return null;

  const language = localStorage.getItem('kentexa_lang') || 'sw';
  const isEnglish = language === 'en';
  const title = isEnglish ? 'Take KenteXa with you' : 'Beba KenteXa kila mahali';
  const description = isEnglish
    ? 'Shop, connect with businesses, resell products and track parcels directly from the KenteXa app.'
    : 'Nunua, ungana na biashara, uza tena upate faida na fuatilia mizigo kupitia app ya KenteXa.';
  const install = isEnglish ? 'Get it on Google Play' : 'Pakua Google Play';
  const later = isEnglish ? 'Maybe later' : 'Labda baadaye';

  const close = () => {
    try { localStorage.setItem(DISMISSED_KEY, '1'); } catch { /* storage blocked */ }
    setVisible(false);
  };

  return (
    <div role="region" aria-labelledby="kentexa-app-promo-title" data-testid="app-promo-banner"
      style={{ position: 'fixed', left: 12, right: 12, bottom: 'max(12px, env(safe-area-inset-bottom, 0px))', zIndex: 900,
        background: '#fff', borderRadius: 16, boxShadow: '0 8px 30px rgba(15,20,25,.18)', border: '1px solid #e5e7eb',
        display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', boxSizing: 'border-box', maxWidth: 560, margin: '0 auto' }}>
      <img src="/logo192.png" alt="" width="44" height="44" style={{ borderRadius: 10, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div id="kentexa-app-promo-title" style={{ fontSize: 15, fontWeight: 800, color: '#0f1419' }}>{title}</div>
        <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer"
          style={{ fontSize: 13, fontWeight: 700, color: '#1459c7', textDecoration: 'none' }}>{install}</a>
      </div>
      <button type="button" onClick={close} aria-label={later}
        style={{ border: 0, background: 'transparent', color: '#64748b', fontSize: 20, lineHeight: 1, padding: 6, cursor: 'pointer', flexShrink: 0 }}>×</button>
    </div>
  );
}
