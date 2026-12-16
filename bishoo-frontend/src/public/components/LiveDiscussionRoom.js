import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { io } from 'socket.io-client';
import api from '../../api/api';
import { API_BASE_URL } from '../../api/baseUrl';
import { commenterIdentity } from '../utils/publicActor';
import { formatName } from '../utils/kentexaText';
import ImageStudio from './ImageStudio';

// TikTok-style comments sheet for a live discussion. It slides up over the feed, keeps the
// input pinned at the bottom, and checks for new comments every 15 seconds only while the sheet
// is open and the tab is visible. If the reader has scrolled down, new comments wait behind a
// pill instead of jumping onto the screen. Replies open the full post.
const INK = '#0f1419';
const MUTED = '#536471';
const BLUE = '#1d4ed8';
const POLL_MS = 15000;

const ago = (iso, t) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return t('live.room_ago_now');
  if (s < 3600) return `${Math.floor(s / 60)} ${t('live.room_ago_min')}`;
  return `${Math.floor(s / 3600)} ${t('live.room_ago_hr')}`;
};

export default function LiveDiscussionRoom({ discussion, isLoggedIn, onClose, onNavigate, currentUser = null, page = false, onDetailsChanged = null }) {
  const { t } = useTranslation();
  const postId = discussion.postId;
  // Locked by the organiser or Kentexa: no new comments (owner approved 2026-12-14).
  const isEnded = discussion.status === 'ended';
  const locked = discussion.isLocked === true || isEnded;
  const [comments, setComments] = useState([]);
  const [pending, setPending] = useState([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const detailsRef = useRef(null);
  detailsRef.current = onDetailsChanged;
  // Top of the room: cover, headline, summary and score. Only the organiser (or an admin) edits them.
  const [details, setDetails] = useState(discussion.eventDetails || {});
  useEffect(() => { setDetails(discussion.eventDetails || {}); }, [discussion.id, discussion.eventDetails]);
  const isOrganiser = !!currentUser?.id && Number(currentUser.id) === Number(discussion.organiserUserId);
  // Football rooms keep the match scoreboard; every other category shows its own three detail lines.
  const slug = discussion.categorySlug || 'football';
  const isFootball = slug === 'football';
  const factLabels = [0, 1, 2].map((i) => t(`live.fact_${slug}_${i}`, { defaultValue: '' }));
  const facts = Array.isArray(details.facts) ? details.facts : [];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const [coverPick, setCoverPick] = useState(null);
  const [studioPhoto, setStudioPhoto] = useState(null);
  const [saveState, setSaveState] = useState('');

  const startEdit = () => {
    const sc = details.score || {};
    setDraft({ summary: details.summary || '', homeName: sc.homeName || '', awayName: sc.awayName || '',
      home: sc.home ?? 0, away: sc.away ?? 0, minute: sc.minute || '', note: sc.note || '',
      facts: [0, 1, 2].map((i) => facts[i] || '') });
    setCoverPick(null); setSaveState(''); setEditing(true);
  };
  const pickCover = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) setStudioPhoto({ file, preview: URL.createObjectURL(file) });
  };
  const saveDetails = async () => {
    setSaveState('saving');
    try {
      let coverImageUrl = details.coverImageUrl || null;
      if (coverPick) {
        const form = new FormData();
        form.append('files', coverPick.file);
        const up = await api.post('/upload/images', form, { headers: { 'Content-Type': 'multipart/form-data' } });
        coverImageUrl = up.data?.urls?.[0] || coverImageUrl;
      }
      const r = await api.patch(`/live-discussions/${discussion.id}/details`, {
        coverImageUrl,
        summary: draft.summary,
        ...(isFootball
          ? { score: { homeName: draft.homeName, awayName: draft.awayName, home: Number(draft.home) || 0, away: Number(draft.away) || 0, minute: draft.minute, note: draft.note } }
          : { facts: (draft.facts || []).map((f) => (f || '').trim()).filter(Boolean) }),
      });
      setDetails(r?.data?.eventDetails || details);
      setEditing(false); setCoverPick(null); setSaveState('');
    } catch { setSaveState('error'); }
  };
  // Reply to one comment (one level, like the comments below it). Null when writing a new comment.
  const [replyTo, setReplyTo] = useState(null);
  const listRef = useRef(null);
  const atTop = () => (listRef.current ? listRef.current.scrollTop < 40 : true);

  // Live discussions: the newest PAGE comments first; older ones load on request (owner approved 2026-12-14).
  const PAGE = 50;
  const [people, setPeople] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const load = async ({ silent = false } = {}) => {
    try {
      const r = await api.get(`/feed/${postId}/comments`, { params: { limit: PAGE } });
      const fresh = Array.isArray(r?.data) ? r.data : [];
      const freshIds = new Set(fresh.map((c) => c.id));
      const oldestFresh = fresh.length ? Math.min(...fresh.map((c) => c.id)) : Infinity;
      if (!silent || atTop()) {
        // Keep the older pages the reader already loaded; only the newest window is refreshed.
        setComments((cur) => [...cur.filter((c) => c.id < oldestFresh && !freshIds.has(c.id)), ...fresh]);
        setPending([]);
        setHasMore(fresh.length >= PAGE);
        return;
      }
      const shown = new Set(comments.map((c) => c.id));
      setPending(fresh.filter((c) => !shown.has(c.id)));
    } catch {
      if (!silent) setComments([]);
    }
  };
  const loadRef = useRef(load);
  loadRef.current = load;

  const loadOlder = async () => {
    const top = comments.filter((c) => !c.parentId);
    if (loadingOlder || !top.length) return;
    setLoadingOlder(true);
    try {
      const oldest = Math.min(...top.map((c) => c.id));
      const r = await api.get(`/feed/${postId}/comments`, { params: { limit: PAGE, before: oldest } });
      const older = Array.isArray(r?.data) ? r.data : [];
      setComments((cur) => {
        const have = new Set(cur.map((c) => c.id));
        return [...older.filter((c) => !have.has(c.id)), ...cur];
      });
      setHasMore(older.length >= PAGE);
    } catch {
      setError(t('live.create_error'));
    } finally { setLoadingOlder(false); }
  };

  // Live: who is watching, and a refresh when someone comments (no content over the socket).
  useEffect(() => {
    let socket = null;
    try {
      socket = io(`${API_BASE_URL}/live`, { transports: ['websocket', 'polling'] });
      socket.emit('join', { postId });
      socket.on('presence', (p) => { if (p && p.postId === postId) setPeople(Number(p.count) || 0); });
      socket.on('comment', (p) => { if (p && p.postId === postId) loadRef.current({ silent: true }); });
      socket.on('details', (p) => { if (p && p.postId === postId && detailsRef.current) detailsRef.current(); });
    } catch {
      socket = null; // the 15-second check below still keeps the room current
    }
    return () => {
      if (socket) { socket.emit('leave', { postId }); socket.disconnect(); }
    };
  }, [postId]);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      load({ silent: true });
    }, POLL_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  const showPending = () => {
    setComments((cur) => [...pending, ...cur]);
    setPending([]);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  // Like = the comment's helpful vote (the same one the comment threads use).
  const toggleLike = async (commentId) => {
    try {
      const r = await api.post(`/comments/${commentId}/helpful`);
      const apply = (c) => (c.id === commentId ? { ...c, likedByMe: !!r.data.helpful, helpfulCount: Number(r.data.helpfulCount) || 0 } : c);
      setComments((cur) => cur.map((c) => ({ ...apply(c), replies: (c.replies || []).map(apply) })));
    } catch (err) {
      setError(err?.response?.data?.message || t('live.create_error'));
    }
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending || locked) return;
    setSending(true); setError('');
    try {
      await api.post(`/feed/${postId}/comments`, replyTo ? { body, parentId: replyTo.id } : { body });
      setText('');
      setReplyTo(null);
      await load();
      if (listRef.current) listRef.current.scrollTop = 0;
    } catch (err) {
      setError(err?.response?.data?.message || t('live.create_error'));
    } finally { setSending(false); }
  };

  const linkStyle = (on) => ({ border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', color: on ? BLUE : MUTED });

  const renderComment = (c, isReply) => {
    const who = commenterIdentity(c);
    const name = formatName(who?.name) || '';
    return (
      <div data-testid={`live-comment-${c.id}`} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        {who?.photo ? (
          <img data-testid={`live-comment-photo-${c.id}`} src={who.photo} alt="" width={isReply ? 26 : 32} height={isReply ? 26 : 32}
            style={{ width: isReply ? 26 : 32, height: isReply ? 26 : 32, borderRadius: '50%', objectFit: 'cover', flex: `0 0 ${isReply ? 26 : 32}px` }} />
        ) : (
          <span aria-hidden="true" style={{ width: isReply ? 26 : 32, height: isReply ? 26 : 32, borderRadius: '50%', background: '#d6e4f0', color: INK, fontSize: isReply ? 11 : 13, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: `0 0 ${isReply ? 26 : 32}px` }}>
            {(name || '?').charAt(0).toUpperCase()}
          </span>
        )}
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 13, color: MUTED }}>
            <b style={{ color: INK }}>{name}</b> · {ago(c.createdAt, t)}
          </span>
          <span style={{ fontSize: 14, color: INK, lineHeight: '20px', overflowWrap: 'anywhere' }}>
            {c.isDeleted ? '' : c.body}
          </span>
          {!c.isDeleted && isLoggedIn && (
            <span style={{ display: 'flex', gap: 14, fontSize: 12, marginTop: 2 }}>
              <button type="button" data-testid={`live-like-${c.id}`} aria-pressed={!!c.likedByMe} onClick={() => toggleLike(c.id)} style={linkStyle(!!c.likedByMe)}>
                {t('live.room_like')}{c.helpfulCount > 0 ? ` · ${c.helpfulCount}` : ''}
              </button>
              {!isReply && !locked && (
                <button type="button" data-testid={`live-reply-${c.id}`} onClick={() => setReplyTo({ id: c.id, name })} style={linkStyle(false)}>
                  {t('live.room_reply')}
                </button>
              )}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div data-testid="live-room" role="dialog" aria-modal="true" aria-label={discussion.title}
      style={page
        ? { position: 'fixed', inset: 0, zIndex: 1000, background: '#fff', display: 'flex', justifyContent: 'center' }
        : { position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(15,20,25,0.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 'calc(80px + env(safe-area-inset-bottom, 0px))', boxSizing: 'border-box' }}
      onClick={page ? undefined : (e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ width: '100%', maxWidth: page ? 720 : 520, height: page ? '100%' : 'min(78vh, calc(100vh - 160px))', background: '#fff', borderRadius: page ? 0 : '18px 18px 0 0', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 0 4px' }}>
          <span style={{ width: 40, height: 4, borderRadius: 2, background: '#cfd9de' }} />
        </div>
        <div data-testid="live-room-hero" style={{ position: 'relative', height: 168, flex: '0 0 auto', background: 'linear-gradient(135deg,#1d4ed8,#0f1419)', overflow: 'hidden' }}>
          {(coverPick?.preview || details.coverImageUrl) && (
            <img data-testid="live-room-cover" src={coverPick?.preview || details.coverImageUrl} alt=""
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
          )}
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg,rgba(15,20,25,0.1),rgba(15,20,25,0.85))' }} />
          <button type="button" onClick={onClose} aria-label={t('live.room_close')}
            style={{ position: 'absolute', top: 8, right: 10, background: 'rgba(15,20,25,0.55)', color: '#fff', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 20, lineHeight: 1, cursor: 'pointer' }}>×</button>
          <div style={{ position: 'absolute', left: 16, right: 16, bottom: 12, color: '#fff' }}>
            {isEnded && (
          <span data-testid="live-room-ended-badge" style={{ position: 'absolute', left: 16, top: 12, background: '#374151', color: '#fff', borderRadius: 4, padding: '2px 7px', fontSize: 11, fontWeight: 800, letterSpacing: 0.5 }}>{t('live.room_ended_badge')}</span>
        )}
        {discussion.status === 'active' && (
              <span data-testid="live-room-live" style={{ display: 'inline-block', background: '#dc2626', borderRadius: 4, padding: '2px 7px', fontSize: 11, fontWeight: 800, letterSpacing: 0.5, marginBottom: 6 }}>{t('live.room_live')}</span>
            )}
            <div style={{ fontSize: 18, fontWeight: 800, lineHeight: '22px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{discussion.title}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 16px', borderBottom: '1px solid #eff3f4' }}>
          <b style={{ fontSize: 15, color: INK, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('live.room_title')} · {comments.length}
            {people != null && <span data-testid="live-room-people" style={{ fontWeight: 600, color: MUTED }}> · {t('live.room_people', { n: people })}</span>}
          </b>
          {isOrganiser && !editing && (
            <button type="button" data-testid="live-room-edit" onClick={startEdit}
              style={{ background: 'none', border: '1px solid #cfd9de', borderRadius: 999, padding: '4px 12px', fontSize: 13, fontWeight: 700, color: BLUE, cursor: 'pointer', fontFamily: 'inherit' }}>
              {t('live.room_edit')}
            </button>
          )}
        </div>
        {!editing && !isFootball && facts.some(Boolean) && (
          <div data-testid="live-room-facts" style={{ padding: '10px 16px', borderBottom: '1px solid #eff3f4', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {details.summary && <p style={{ margin: 0, fontSize: 14, color: INK, lineHeight: '20px' }}>{details.summary}</p>}
            {facts.map((f, i) => (f ? (
              <div key={i} style={{ display: 'flex', gap: 8, fontSize: 14, lineHeight: '20px' }}>
                <span style={{ color: MUTED, minWidth: 96, flex: '0 0 auto' }}>{factLabels[i]}</span>
                <b style={{ color: INK, minWidth: 0, overflowWrap: 'anywhere' }}>{f}</b>
              </div>
            ) : null))}
          </div>
        )}
        {!editing && isFootball && (details.summary || (details.score && (details.score.homeName || details.score.awayName))) && (
          <div style={{ padding: '10px 16px', borderBottom: '1px solid #eff3f4', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {details.summary && <p data-testid="live-room-summary" style={{ margin: 0, fontSize: 14, color: INK, lineHeight: '20px' }}>{details.summary}</p>}
            {details.score && (details.score.homeName || details.score.awayName) && (
              <div data-testid="live-room-score" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, fontSize: 16, fontWeight: 800, color: INK }}>
                <span style={{ textAlign: 'right', flex: 1 }}>{details.score.homeName || '—'}</span>
                <span style={{ background: '#eff3f4', borderRadius: 8, padding: '2px 10px' }}>{details.score.home ?? 0} – {details.score.away ?? 0}</span>
                <span style={{ flex: 1 }}>{details.score.awayName || '—'}</span>
              </div>
            )}
            {details.score && (details.score.minute || details.score.note) && (
              <span style={{ fontSize: 13, color: MUTED, textAlign: 'center' }}>{[details.score.minute, details.score.note].filter(Boolean).join(' · ')}</span>
            )}
          </div>
        )}
        {editing && (
          <div data-testid="live-room-editor" style={{ padding: '10px 16px', borderBottom: '1px solid #eff3f4', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ fontSize: 13, color: MUTED }}>
              {t('live.room_cover')}
              <input data-testid="live-room-cover-input" type="file" accept="image/*" onChange={pickCover} style={{ display: 'block', marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 13, color: MUTED }}>
              {t('live.room_about')}
              <input data-testid="live-room-summary-input" value={draft.summary} maxLength={200} onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4, border: '1px solid #cfd9de', borderRadius: 8, padding: '8px 10px', fontSize: 14, fontFamily: 'inherit' }} />
            </label>
{isFootball ? (<>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 64px 64px 1fr', gap: 6, alignItems: 'end' }}>
              <input aria-label={t('live.room_home')} placeholder={t('live.room_home')} value={draft.homeName} maxLength={30} onChange={(e) => setDraft({ ...draft, homeName: e.target.value })} style={{ minWidth: 0, border: '1px solid #cfd9de', borderRadius: 8, padding: '7px', fontSize: 14, fontFamily: 'inherit' }} />
              <input aria-label="home score" type="number" min="0" max="99" value={draft.home} onChange={(e) => setDraft({ ...draft, home: e.target.value })} style={{ border: '1px solid #cfd9de', borderRadius: 8, padding: '7px', fontSize: 14 }} />
              <input aria-label="away score" type="number" min="0" max="99" value={draft.away} onChange={(e) => setDraft({ ...draft, away: e.target.value })} style={{ border: '1px solid #cfd9de', borderRadius: 8, padding: '7px', fontSize: 14 }} />
              <input aria-label={t('live.room_away')} placeholder={t('live.room_away')} value={draft.awayName} maxLength={30} onChange={(e) => setDraft({ ...draft, awayName: e.target.value })} style={{ minWidth: 0, border: '1px solid #cfd9de', borderRadius: 8, padding: '7px', fontSize: 14, fontFamily: 'inherit' }} />
            </div>
            <input aria-label={t('live.room_minute')} placeholder={t('live.room_minute')} value={draft.minute} maxLength={10} onChange={(e) => setDraft({ ...draft, minute: e.target.value })} style={{ border: '1px solid #cfd9de', borderRadius: 8, padding: '7px 10px', fontSize: 14, fontFamily: 'inherit' }} />
            <input aria-label={t('live.room_note')} placeholder={t('live.room_note')} value={draft.note} maxLength={160} onChange={(e) => setDraft({ ...draft, note: e.target.value })} style={{ border: '1px solid #cfd9de', borderRadius: 8, padding: '7px 10px', fontSize: 14, fontFamily: 'inherit' }} />
            </>) : (
              [0, 1, 2].map((i) => (
                <label key={i} style={{ fontSize: 13, color: MUTED }}>
                  {factLabels[i]}
                  <input aria-label={factLabels[i]} value={(draft.facts || [])[i] || ''} maxLength={80}
                    onChange={(e) => { const next = [...(draft.facts || ['', '', ''])]; next[i] = e.target.value; setDraft({ ...draft, facts: next }); }}
                    style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4, border: '1px solid #cfd9de', borderRadius: 8, padding: '8px 10px', fontSize: 14, fontFamily: 'inherit' }} />
                </label>
              ))
            )}
            {saveState === 'error' && <span role="status" style={{ fontSize: 13, color: '#b91c1c' }}>{t('live.room_save_error')}</span>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => { setEditing(false); setCoverPick(null); }} style={{ background: 'none', border: '1px solid #cfd9de', borderRadius: 999, padding: '6px 14px', fontSize: 13, fontWeight: 700, color: MUTED, cursor: 'pointer', fontFamily: 'inherit' }}>{t('live.room_cancel_edit')}</button>
              <button type="button" data-testid="live-room-save" onClick={saveDetails} disabled={saveState === 'saving'}
                style={{ background: BLUE, border: 'none', borderRadius: 999, padding: '6px 16px', fontSize: 13, fontWeight: 700, color: '#fff', cursor: 'pointer', fontFamily: 'inherit', opacity: saveState === 'saving' ? 0.6 : 1 }}>
                {saveState === 'saving' ? t('live.room_saving') : t('live.room_save')}
              </button>
            </div>
          </div>
        )}
        {studioPhoto && (
          <ImageStudio photo={studioPhoto} onClose={() => setStudioPhoto(null)}
            onSave={(r) => { setCoverPick({ file: r.file, preview: r.preview }); setStudioPhoto(null); }} />
        )}

        {pending.length > 0 && (
          <button type="button" data-testid="live-room-new" onClick={showPending}
            style={{ alignSelf: 'center', margin: '8px 0 0', background: BLUE, color: '#fff', border: 'none', borderRadius: 999, padding: '6px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
            {pending.length} {t('live.room_new')}
          </button>
        )}

        <div ref={listRef} data-testid="live-room-list" style={{ flex: 1, overflowY: 'auto', padding: '8px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {hasMore && (
            <button type="button" data-testid="live-load-older" onClick={loadOlder} disabled={loadingOlder}
              style={{ alignSelf: 'center', background: 'none', border: '1px solid #cfd9de', borderRadius: 999, padding: '6px 14px', fontSize: 13, fontWeight: 700, color: BLUE, cursor: 'pointer', fontFamily: 'inherit', opacity: loadingOlder ? 0.6 : 1 }}>
              {loadingOlder ? t('live.room_loading') : t('live.room_older')}
            </button>
          )}
          {comments.length === 0 && (
            <div style={{ fontSize: 14, color: MUTED, padding: '24px 0', textAlign: 'center' }}>{t('live.room_empty')}</div>
          )}
          {comments.map((c) => (
            <div key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {renderComment(c, false)}
              {(c.replies || []).length > 0 && (
                <div data-testid={`live-replies-${c.id}`} style={{ marginLeft: 42, display: 'flex', flexDirection: 'column', gap: 10, borderLeft: '2px solid #eff3f4', paddingLeft: 10 }}>
                  {c.replies.map((r) => <React.Fragment key={r.id}>{renderComment(r, true)}</React.Fragment>)}
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={{ borderTop: '1px solid #eff3f4', padding: '10px 16px calc(10px + env(safe-area-inset-bottom, 0px))', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {error && <span role="alert" style={{ fontSize: 13, color: '#dc2626' }}>{error}</span>}
          {replyTo && !locked && (
            <span data-testid="live-reply-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: MUTED }}>
              <span>{t('live.room_replying')} <b style={{ color: INK }}>{replyTo.name}</b></span>
              <button type="button" aria-label={t('live.room_cancel_reply')} onClick={() => setReplyTo(null)} style={linkStyle(false)}>×</button>
            </span>
          )}
          {locked ? (
            <span data-testid="live-room-locked" style={{ fontSize: 14, fontWeight: 700, color: MUTED, textAlign: 'center', padding: '6px 0' }}>{isEnded ? t('live.room_ended') : t('live.room_locked')}</span>
          ) : isLoggedIn ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input data-testid="live-room-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('live.room_placeholder')} disabled={sending}
                maxLength={1000} onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
                style={{ flex: 1, minWidth: 0, border: '1px solid #cfd9de', borderRadius: 999, padding: '10px 14px', fontSize: 14, fontFamily: 'inherit' }} />
              <button type="button" data-testid="live-room-send" onClick={send} disabled={sending || !text.trim() || locked}
                style={{ background: BLUE, color: '#fff', border: 'none', borderRadius: 999, padding: '10px 16px', fontSize: 14, fontWeight: 700, cursor: 'pointer', opacity: sending || !text.trim() || locked ? 0.6 : 1, fontFamily: 'inherit' }}>
                {t('live.room_send')}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => onNavigate && onNavigate('PublicLogin')}
              style={{ background: BLUE, color: '#fff', border: 'none', borderRadius: 999, padding: '10px 16px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
              {t('live.room_join')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
