/**
 * SeriesCard.js — one series as a card (Mfululizo, #410): cover or the KenteXa blue, "SEHEMU n",
 * the title, publisher and followers. Used on the topic page, the jumuiya page and Home's tray.
 */
import React from 'react';
import { SeriesMark } from './SeriesBar';
import { useTranslation } from 'react-i18next';
import { formatName, formatTitle } from '../utils/kentexaText';
import { coverImage, coverFallback } from '../utils/seriesCover';

const INK = '#0f1419';
const MUTED = '#536471';
const BLUE = '#1d4ed8';

export const SeriesCard = ({ s, onNavigate, width = 240 }) => {
  const { t } = useTranslation();
  return (
  <button type="button" data-testid={`series-card-${s.id}`} onClick={() => onNavigate(`Series-${s.id}`)}
    style={{ flex: `0 0 ${width}px`, border: '1px solid #e1e8ed', borderRadius: 14, overflow: 'hidden', background: '#fff', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', padding: 0, display: 'flex', flexDirection: 'column' }}>
    <span style={{ height: 96, display: 'block', position: 'relative', background: coverImage(s.coverUrl) ? '#f1f5f9' : coverFallback(s.coverUrl) }}>
      {coverImage(s.coverUrl) && <img src={coverImage(s.coverUrl)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
      <span style={{ position: 'absolute', left: 8, bottom: 8, background: '#fff', color: BLUE, fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <SeriesMark size={11} />{t('series.episode_badge')} {s.episodes}
      </span>
    </span>
    <span style={{ padding: '8px 10px 10px', display: 'flex', flexDirection: 'column', gap: 3 }}>
      <b style={{ fontSize: 14, lineHeight: '19px', color: INK, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{formatTitle(s.title)}</b>
      <span style={{ fontSize: 12, color: MUTED }}>{formatName(s.publisher)}{s.followers ? ` · ${t('series.followers')} ${s.followers}` : ''}{s.views != null ? ` · ${t('series.readers')} ${Number(s.views).toLocaleString('en-US')}` : ''}</span>
    </span>
  </button>
  );
};

/** The profile's series row (approved design): the cover, title and episode count, one tap to open. */
export const SeriesRow = ({ s, onNavigate }) => {
  const { t } = useTranslation();
  return (
  <button type="button" data-testid={`series-row-${s.id}`} onClick={() => onNavigate(`Series-${s.id}`)}
    style={{ display: 'flex', gap: 14, alignItems: 'stretch', width: '100%', boxSizing: 'border-box', padding: 12, background: '#fff', border: '1px solid #e8ecf0', borderRadius: 18, boxShadow: '0 1px 2px rgba(11,18,32,.04),0 8px 24px rgba(11,18,32,.06)', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: INK }}>
    <span style={{ width: 96, height: 128, borderRadius: 10, flexShrink: 0, overflow: 'hidden', background: coverImage(s.coverUrl) ? '#f1f5f9' : coverFallback(s.coverUrl), position: 'relative' }}>
      {coverImage(s.coverUrl) && <img src={coverImage(s.coverUrl)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
    </span>
    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <b style={{ fontFamily: '"Playfair Display",Georgia,serif', fontSize: 17, lineHeight: '22px', color: INK, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{formatTitle(s.title)}</b>
      <span style={{ fontSize: 12, color: MUTED }}>{t('series.episode')} {s.episodes}</span>
      {s.price != null && <span data-testid="series-row-price" style={{ fontSize: 15, fontWeight: 800, color: INK }}>TZS {Number(s.price).toLocaleString('en-US')}</span>}
      <span style={{ marginTop: 'auto', alignSelf: 'flex-start', height: 30, padding: '0 13px', borderRadius: 15, background: INK, color: '#fff', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>{t('series.read_series')}</span>
    </span>
  </button>
  );
};

/** Only real series rows (guards against any other answer). */
export const seriesRows = (data) => (Array.isArray(data) ? data.filter((x) => x && x.id && x.title && Number(x.episodes) > 0) : []);

export default SeriesCard;
