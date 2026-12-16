import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';
import LiveDiscussionRoom from '../components/LiveDiscussionRoom';

/**
 * A live discussion on its own full page (owner approved 2026-12-16): back to Home, and it reloads
 * when the organiser changes the cover, summary, score or status.
 */
export default function LiveRoomPage({ discussionId, onNavigate, isLoggedIn, currentUser = null }) {
  const { t } = useTranslation();
  const [discussion, setDiscussion] = useState(null);
  const [state, setState] = useState('loading');
  const back = () => { if (onNavigate) onNavigate('Home'); };

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/live-discussions/${discussionId}`);
      if (r && r.data && r.data.id) { setDiscussion(r.data); setState('ready'); return; }
    } catch { /* fall through */ }
    setState((s) => (s === 'ready' ? s : 'missing'));
  }, [discussionId]);

  useEffect(() => { load(); }, [load]);

  if (state === 'loading') {
    return <div data-testid="live-page-loading" style={{ padding: 24, color: '#536471' }}>{t('live.room_loading')}</div>;
  }
  if (state === 'missing') {
    return (
      <div data-testid="live-page-missing" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p style={{ margin: 0 }}>{t('live.room_missing')}</p>
        <button type="button" onClick={back} style={{ alignSelf: 'flex-start', border: '1px solid #cfd9de', borderRadius: 999, padding: '6px 14px', background: '#fff', cursor: 'pointer' }}>{t('live.room_back')}</button>
      </div>
    );
  }
  return (
    <LiveDiscussionRoom
      page
      discussion={discussion}
      isLoggedIn={isLoggedIn}
      currentUser={currentUser}
      onClose={back}
      onNavigate={onNavigate}
      onDetailsChanged={load}
    />
  );
}
