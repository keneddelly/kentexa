/**
 * PostPhotos.js — a Moment with 2 to 10 photos, shown as a swipeable carousel
 * (Instagram/TikTok style, not a mosaic). Swiping uses native horizontal scrolling
 * with snap-to-photo, so no library is needed. Each photo keeps its own shape in a
 * 4:5 frame and is never cropped. A "n/N" counter sits top right, dots sit under the
 * photo, and the price (from the linked record) stays on the photo. A tap opens the
 * photo full screen, where the same swipe moves between photos.
 * A single photo keeps the frame in PostCard, so this is used only for two or more.
 */
import React, { useEffect, useRef, useState } from 'react';

const WH = '#FFFFFF';
const MAX = 10;
const imgStyle = { width: '100%', height: '100%', objectFit: 'contain', display: 'block', background: '#f1f5f9' };
const track = { display: 'flex', overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain' };
const slide = { flex: '0 0 100%', scrollSnapAlign: 'start', scrollSnapStop: 'always', position: 'relative', padding: 0, margin: 0, border: 'none', cursor: 'pointer', background: '#f1f5f9', minWidth: 0 };
const navBtn = { position: 'absolute', top: '50%', transform: 'translateY(-50%)', width: 40, height: 40, borderRadius: 20, border: 'none', background: 'rgba(255,255,255,0.14)', color: WH, fontSize: 22, cursor: 'pointer' };

export default function PostPhotos({ photos = [], price = 0, priceLabel = '', title = '' }) {
  const list = photos.filter((p) => p && p.url).slice(0, MAX);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(null); // index shown full screen, or null
  const trackRef = useRef(null);
  const viewerRef = useRef(null);

  const indexFromScroll = (el) => (el && el.clientWidth ? Math.round(el.scrollLeft / el.clientWidth) : 0);
  const onTrackScroll = (e) => setIndex(Math.min(list.length - 1, Math.max(0, indexFromScroll(e.currentTarget))));
  const goTo = (el, i) => { if (el) el.scrollLeft = i * el.clientWidth; };

  // Open the viewer at the tapped photo.
  useEffect(() => {
    if (open === null || !viewerRef.current) return;
    viewerRef.current.scrollLeft = open * viewerRef.current.clientWidth;
  }, [open]);

  useEffect(() => {
    if (open === null) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(null);
      if (e.key === 'ArrowRight') { const n = Math.min(list.length - 1, indexFromScroll(viewerRef.current) + 1); goTo(viewerRef.current, n); setOpen(n); }
      if (e.key === 'ArrowLeft') { const n = Math.max(0, indexFromScroll(viewerRef.current) - 1); goTo(viewerRef.current, n); setOpen(n); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, list.length]);

  if (list.length < 2) return null;

  return (
    <>
      <div data-testid="post-photos" role="region" aria-roledescription="carousel" aria-label={title || 'Picha'}
        style={{ position: 'relative', borderRadius: 16, overflow: 'hidden', border: '1px solid #eff3f4', maxWidth: '100%' }}>
        <div ref={trackRef} onScroll={onTrackScroll} data-testid="post-photo-track" style={{ ...track }}>
          {list.map((p, i) => (
            <button key={p.url + i} type="button" onClick={() => setOpen(i)} aria-label={`Picha ${i + 1} kati ya ${list.length}`}
              data-testid="post-photo-cell" style={{ ...slide, aspectRatio: '4 / 5' }}>
              <img src={p.url} alt="" style={imgStyle} loading="lazy" />
            </button>
          ))}
        </div>

        <span data-testid="photo-counter" style={{ position: 'absolute', top: 8, right: 8, padding: '2px 8px', borderRadius: 10,
          background: 'rgba(15,20,25,0.72)', color: WH, fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}>
          {index + 1}/{list.length}
        </span>

        {price > 0 && (
          <span data-testid="photo-price" style={{ position: 'absolute', left: 10, bottom: 30, padding: '4px 10px', borderRadius: 14,
            background: 'rgba(15,20,25,0.78)', color: WH, fontSize: 14, fontWeight: 800, pointerEvents: 'none' }}>{priceLabel}</span>
        )}

        <div data-testid="photo-dots" aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 10, display: 'flex', justifyContent: 'center', gap: 6, pointerEvents: 'none' }}>
          {list.map((_, i) => (
            <span key={i} style={{ width: 7, height: 7, borderRadius: 4, background: i === index ? WH : 'rgba(255,255,255,0.45)' }} />
          ))}
        </div>
      </div>

      {open !== null && (
        <div role="dialog" aria-modal="true" aria-label={title || 'Picha'} data-testid="photo-viewer"
          onClick={() => setOpen(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 5000, background: 'rgba(0,0,0,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div ref={viewerRef} onClick={() => setOpen(null)} onScroll={(e) => { const i = indexFromScroll(e.currentTarget); setOpen((cur) => (cur === null ? null : Math.min(list.length - 1, Math.max(0, i)))); }}
            style={{ ...track, width: '100%', height: '100%', alignItems: 'center' }}>
            {list.map((p, i) => (
              <div key={p.url + i} style={{ flex: '0 0 100%', height: '100%', scrollSnapAlign: 'start', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <img src={p.url} alt="" onClick={(e) => e.stopPropagation()}
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              </div>
            ))}
          </div>
          <span data-testid="viewer-counter" style={{ position: 'absolute', top: 'max(14px, env(safe-area-inset-top))', left: '50%', transform: 'translateX(-50%)',
            color: WH, fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}>{open + 1}/{list.length}</span>
          <button type="button" aria-label="Funga" onClick={() => setOpen(null)}
            style={{ position: 'absolute', top: 'max(8px, env(safe-area-inset-top))', right: 8, width: 40, height: 40, borderRadius: 20, border: 'none', background: 'rgba(255,255,255,0.14)', color: WH, fontSize: 22, cursor: 'pointer' }}>×</button>
          {open > 0 && (
            <button type="button" aria-label="Picha iliyotangulia" onClick={(e) => { e.stopPropagation(); goTo(viewerRef.current, open - 1); setOpen(open - 1); }}
              style={{ ...navBtn, left: 8 }}>‹</button>
          )}
          {open < list.length - 1 && (
            <button type="button" aria-label="Picha inayofuata" onClick={(e) => { e.stopPropagation(); goTo(viewerRef.current, open + 1); setOpen(open + 1); }}
              style={{ ...navBtn, right: 8 }}>›</button>
          )}
        </div>
      )}
    </>
  );
}
