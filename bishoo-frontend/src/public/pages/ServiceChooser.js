/**
 * ServiceChooser (/anza) — the campaign landing for ad sign-ups.
 * Shows every KenteXa service and asks "Unataka kufanya nini?". Choosing one
 * remembers it (campaignIntent), then opens sign-up; after sign-up the person
 * is taken to that service. Sign-up itself is unchanged: phone or email.
 */
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AUDIENCES, Icon } from './Welcome';
import { setIntent } from '../../utils/campaignIntent';

// Swahili unless the visitor chose a language (?lang= or a saved choice). Not saved here, so the
// first-visit language picker still opens and the visitor can switch.
const hasLanguageChoice = () => {
  try {
    return !!new URLSearchParams(window.location.search).get('lang') || !!localStorage.getItem('kentexa_lang');
  } catch { return false; }
};

const CSS = `
.kxa{min-height:100vh;background:#fff;color:#0f1419;font-family:inherit}
.kxa *{box-sizing:border-box}
.kxa-in{max-width:960px;margin:0 auto;padding-block:20px 48px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
.kxa-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.kxa-mark{font-size:22px;font-weight:900;letter-spacing:-.4px;color:#0b1224}
.kxa-mark span{color:#1d4ed8}
.kxa-login{height:40px;padding:0 16px;border-radius:20px;border:1px solid #cfd8e3;background:#fff;color:#0f1419;font:inherit;font-size:14px;font-weight:700;cursor:pointer}
.kxa h1{font-size:clamp(26px,6vw,34px);line-height:1.2;margin:28px 0 8px;text-wrap:balance}
.kxa-lead,.kxa-note{color:#536471;font-size:15px;line-height:1.5;margin:0}
.kxa-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin-top:22px}
.kxa-card{display:flex;flex-direction:column;align-items:flex-start;gap:8px;min-width:0;text-align:left;border:1px solid #e6ecf0;background:#fff;color:inherit;border-radius:16px;padding:16px;cursor:pointer;font:inherit}
.kxa-card:hover{border-color:#c7d2fe;box-shadow:0 10px 28px #0f172a14}
.kxa-card:focus-visible{outline:3px solid #1d4ed8;outline-offset:2px}
.kxa-card b{font-size:16px}
.kxa-card span{font-size:14px;color:#536471;line-height:1.45}
.kxa-ic{width:42px;height:42px;border-radius:12px;background:#eef2ff;color:#1d4ed8;display:flex;align-items:center;justify-content:center}
.kxa-note{margin-top:20px;font-size:13px}
`;

const ServiceChooser = ({ onNavigate }) => {
  const { t, i18n } = useTranslation();
  useEffect(() => {
    if (!hasLanguageChoice()) i18n.changeLanguage('sw');
  }, [i18n]);
  const choose = (intent) => {
    setIntent(intent);
    onNavigate('Register');
  };
  return (
    <main className="kxa">
      <style>{CSS}</style>
      <div className="kxa-in">
        <header className="kxa-top">
          <span className="kxa-mark">Kent<span>exa</span></span>
          <button type="button" className="kxa-login" onClick={() => onNavigate('PublicLogin')}>{t('chooser.login')}</button>
        </header>
        <h1>{t('chooser.title')}</h1>
        <p className="kxa-lead">{t('chooser.lead')}</p>
        <div className="kxa-grid">
          {AUDIENCES.map((a) => (
            <button type="button" key={a.key} className="kxa-card" data-testid={`chooser-${a.key}`} onClick={() => choose(a.intent)}>
              <span className="kxa-ic"><Icon name={a.icon} /></span>
              <b>{t(`welcome.pro.aud.${a.key}.title`)}</b>
              <span>{t(`welcome.pro.aud.${a.key}.desc`)}</span>
            </button>
          ))}
        </div>
        <p className="kxa-note">{t('chooser.note')}</p>
      </div>
    </main>
  );
};

export default ServiceChooser;
