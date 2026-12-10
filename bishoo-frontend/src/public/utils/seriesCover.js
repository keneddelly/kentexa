/**
 * seriesCover.js — a series cover is either a picture (an uploaded image, or episode 1's picture)
 * or a plain colour stored as `color:#rrggbb`. One place reads it, so every surface agrees.
 */
export const COVER_COLORS = ['#0b1220', '#1e3a8a', '#4a1d3d', '#14532d', '#f1ece2', '#18181b'];

export const coverColor = (v) => (typeof v === 'string' && /^color:#[0-9a-f]{6}$/i.test(v) ? v.slice(6) : null);

export const coverImage = (v) => (typeof v === 'string' && /^(https?:\/\/|\/)/i.test(v) ? v : null);

/** CSS background for a cover without a picture: the chosen colour, else the KenteXa blue. */
export const coverFallback = (v) => coverColor(v) || 'linear-gradient(135deg,#0b1224,#13205a 55%,#1d4ed8)';
