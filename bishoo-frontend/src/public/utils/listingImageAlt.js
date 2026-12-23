/**
 * Build listing-specific alternative text from the listing title.
 * This describes the listing context, not unverified visual contents.
 */
export const listingImageAlt = (title, listingType, imageIndex = 0) => {
  const cleanTitle = String(title || '').replace(/\s+/g, ' ').trim();
  const labels = { product: 'product photo', service: 'service photo', classified: 'classified ad photo' };
  const label = labels[listingType] || 'listing photo';
  const position = Number.isInteger(imageIndex) && imageIndex > 0 ? ` ${imageIndex + 1}` : '';
  return cleanTitle ? `${cleanTitle} — ${label}${position} on Kentexa` : `Kentexa ${label}${position}`;
};
