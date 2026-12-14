import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';

// Creator form: publishes a discussion post, then starts the live discussion on it. Only
// creators who are eligible (verified, or enough public posts) can save; the server checks again.
const INK = '#0f1419';
const MUTED = '#536471';
const BLUE = '#1d4ed8';

export default function CreateLiveDiscussion({ onClose, onCreated }) {
  const { t } = useTranslation();
  const [categories, setCategories] = useState([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get('/live-discussions/categories')
      .then((r) => { if (alive && Array.isArray(r?.data)) { setCategories(r.data); if (r.data[0]) setCategory(r.data[0].slug); } })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const save = async () => {
    if (busy || title.trim().length < 3 || !category) return;
    setBusy(true); setError('');
    try {
      const post = await api.post('/feed/publish', {
        type: 'moment', intent: 'discussion', title: title.trim(), body: description.trim() || title.trim(),
      });
      await api.post('/live-discussions/creator', {
        postId: post.data.id, title: title.trim(), description: description.trim() || null, categorySlug: category,
      });
      setDone(true);
      onCreated && onCreated();
    } catch (err) {
      setError(err?.response?.data?.message || t('live.create_error'));
    } finally { setBusy(false); }
  };

  const field = { width: '100%', boxSizing: 'border-box', border: '1px solid #cfd9de', borderRadius: 10, padding: '10px 12px', fontSize: 14, fontFamily: 'inherit' };
  const label = { fontSize: 13, color: MUTED, fontWeight: 700, marginBottom: 4, display: 'block' };

  return (
    <div data-testid="live-create" role="dialog" aria-modal="true" aria-label={t('live.create_button')}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(15,20,25,0.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 'calc(80px + env(safe-area-inset-bottom, 0px))', boxSizing: 'border-box' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ width: '100%', maxWidth: 520, maxHeight: 'calc(100vh - 160px)', overflowY: 'auto', background: '#fff', borderRadius: '18px 18px 0 0', padding: '14px 16px 20px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <b style={{ fontSize: 17, color: INK }}>{t('live.create_button')}</b>
          <button type="button" onClick={onClose} aria-label={t('live.room_close')}
            style={{ background: 'none', border: 'none', fontSize: 22, color: MUTED, cursor: 'pointer', lineHeight: 1, padding: 4 }}>×</button>
        </div>
        {done ? (
          <div role="status" style={{ fontSize: 14, color: INK }}>{t('live.create_done')}</div>
        ) : (
          <>
            <label style={label}>{t('live.create_title_label')}
              <input data-testid="live-create-title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} style={{ ...field, marginTop: 4 }} />
            </label>
            <label style={label}>{t('live.create_desc_label')}
              <textarea data-testid="live-create-desc" value={description} maxLength={2000} rows={3} onChange={(e) => setDescription(e.target.value)} style={{ ...field, marginTop: 4, resize: 'vertical' }} />
            </label>
            <label style={label}>{t('live.create_category_label')}
              <select data-testid="live-create-category" value={category} onChange={(e) => setCategory(e.target.value)} style={{ ...field, marginTop: 4, background: '#fff' }}>
                {categories.map((c) => <option key={c.slug} value={c.slug}>{t(`live.cat_${c.slug}`, { defaultValue: c.labelEn || c.slug })}</option>)}
              </select>
            </label>
            {error && <span role="alert" style={{ fontSize: 13, color: '#dc2626' }}>{error}</span>}
            <button type="button" data-testid="live-create-submit" onClick={save} disabled={busy || title.trim().length < 3 || !category}
              style={{ background: BLUE, color: '#fff', border: 'none', borderRadius: 999, padding: '12px 16px', fontSize: 15, fontWeight: 700, cursor: 'pointer', opacity: busy || title.trim().length < 3 ? 0.6 : 1, fontFamily: 'inherit' }}>
              {t('live.create_submit')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
