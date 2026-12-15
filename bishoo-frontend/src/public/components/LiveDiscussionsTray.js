import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';
import LiveDiscussionRoom from './LiveDiscussionRoom';
import CreateLiveDiscussion from './CreateLiveDiscussion';

// Live Discussions tray on Home (owner approved the look 2026-12-13). Shows active and upcoming
// discussions from GET /live-discussions. Shows nothing when there are none or the list fails,
// so Home never breaks while the feature is off.
const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#e1e8ed';
const BLUE = '#1d4ed8';
const RED = '#dc2626';

export default function LiveDiscussionsTray({ onNavigate, isLoggedIn = false, currentUser = null }) {
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => api.get('/live-discussions', { params: { limit: 6 } }))
      .then((res) => {
        const rows = Array.isArray(res?.data) ? res.data : [];
        if (alive) setItems(rows.filter((r) => r.status === 'active' || r.status === 'upcoming'));
      })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, [reload]);

  if (!items.length && !isLoggedIn) return null;

  return (
    <section data-testid="tray-live" aria-label={t('live.tray_title')}
      style={{ background: '#fff', borderBottom: '1px solid #eff3f4', padding: '12px 0 14px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, padding: '0 16px 10px' }}>
        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <b style={{ fontSize: 17, color: INK }}>{t('live.tray_title')}</b>
          <span style={{ fontSize: 13, color: MUTED }}>{t('live.tray_sub')}</span>
        </span>
        {isLoggedIn && (
          <button type="button" data-testid="live-create-open" onClick={() => setCreating(true)}
            style={{ background: '#fff', color: BLUE, border: `1px solid ${BLUE}`, borderRadius: 999, padding: '6px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}>
            {t('live.create_button')}
          </button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', padding: '0 16px', scrollbarWidth: 'none' }}>
        {items.map((d) => {
          const live = d.status === 'active';
          return (
            <article key={d.id} data-testid={`live-card-${d.id}`}
              style={{ flex: '0 0 260px', border: `1px solid ${LINE}`, borderRadius: 14, overflow: 'hidden', background: '#fff', display: 'flex', flexDirection: 'column' }}>
              <div style={{ height: 76, background: INK, padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxSizing: 'border-box' }}>
                {live ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: RED, color: '#fff', fontSize: 11, fontWeight: 800, padding: '4px 9px', borderRadius: 999, letterSpacing: '0.04em' }}>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#fff', display: 'inline-block' }} />
                    {t('live.live')}
                  </span>
                ) : (
                  <span style={{ background: '#fff', color: BLUE, fontSize: 11, fontWeight: 800, padding: '4px 9px', borderRadius: 999 }}>{t('live.upcoming')}</span>
                )}
                <span style={{ fontSize: 12, color: '#c4cdd5' }}>{d.categorySlug ? t(`live.cat_${d.categorySlug}`, { defaultValue: d.categorySlug }) : ''}</span>
              </div>
              <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <b style={{ fontSize: 15, lineHeight: '20px', color: INK, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{d.title}</b>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                  <button type="button" data-testid={`live-join-${d.id}`}
                    onClick={() => setOpen(d)}
                    style={{ background: BLUE, color: '#fff', border: 'none', fontSize: 13, fontWeight: 700, padding: '7px 14px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit' }}>
                    {t('live.join')}
                  </button>
                </span>
              </div>
            </article>
          );
        })}
      </div>
      {open && (
        <LiveDiscussionRoom discussion={open} isLoggedIn={isLoggedIn} currentUser={currentUser} onNavigate={onNavigate} onClose={() => setOpen(null)} />
      )}
      {creating && (
        <CreateLiveDiscussion onClose={() => setCreating(false)} onCreated={() => setReload((n) => n + 1)} />
      )}
    </section>
  );
}
