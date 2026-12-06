import React, { useEffect, useState } from 'react';
import api from '../../api/api';

/**
 * Mfululizo in the composer (owner 2026-12-06): a writer can put a post or article into one of
 * their published series. The series title is shown on the option, and the series bar on the
 * post shows it to readers, so each episode can be identified.
 */
const SeriesPicker = ({ value, onChange, style }) => {
  const [series, setSeries] = useState([]);
  useEffect(() => {
    let alive = true;
    api.get('/series/my/all')
      .then((r) => { if (alive) setSeries((Array.isArray(r?.data) ? r.data : []).filter((s) => s.status === 'published')); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return (
    <select data-testid="composer-series" aria-label="Mfululizo" value={value || ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
      style={{ maxWidth: '60%', height: 32, borderRadius: 999, border: '1px solid #cfd9de', padding: '0 10px', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: '#0f1419', background: '#fff', ...style }}>
      <option value="">Mfululizo: hakuna</option>
      {series.map((s) => <option key={s.id} value={s.id}>Mfululizo: {s.title}</option>)}
    </select>
  );
};

/** Adds a published post to a series the writer owns, with the post's title as the episode title. */
export const attachToSeries = (postId, seriesId, title) =>
  api.post(`/series/my/${seriesId}/episodes`, { post: postId, title: title || undefined });

export default SeriesPicker;
