import { PUBLIC_SERVICE_AD } from '../services/service-ad-visibility';

/**
 * Candidate queries for the "under a post" sections (see related-ads.ts for the strict match).
 * Kept as SQL builders so the real-PostgreSQL spec runs exactly the SQL the feed runs.
 * Each query returns at most the newest 300 rows; the strict match then keeps up to four.
 */
/**
 * A listing posted as a profile uses commerceProfileId. Older listings have it NULL and belong to the
 * seller's business, so they resolve to that business the same way ClassifiedsService does.
 */
export const RELATED_AD_SQL = () => `
  SELECT x.id, x.title, x.price, x.category, x.subcategory, x.location, x.images, x."commerceProfileId",
         cp."displayName", cp.username, cp."photoUrl"
    FROM public.classified x
    JOIN LATERAL (
      SELECT p.* FROM public.commerce_profile p
       WHERE p.id = COALESCE(x."commerceProfileId",
             (SELECT b.id FROM public.commerce_profile b
               WHERE b."ownerId" = x."sellerId" AND b.type = 'business'
               ORDER BY b.id LIMIT 1))
    ) cp ON true
   WHERE x.status = 'active'
     AND cp.status = 'active'
     AND cp."hiddenFromPublic" = false
   ORDER BY x."createdAt" DESC
   LIMIT 300`;

export const RELATED_PRODUCT_SQL = () => `
  SELECT x.id, x.name AS title, x."displayPrice" AS price, x.category, x.subcategory, x.images, x."commerceProfileId",
         cp."displayName", cp.username, cp."photoUrl"
    FROM public.product x
    JOIN public.commerce_profile cp ON cp.id = x."commerceProfileId"
   WHERE x."isActive" = true AND x."availableOnline" = true AND x.stock > 0
     AND cp.status = 'active' AND cp."hiddenFromPublic" = false
   ORDER BY x."createdAt" DESC
   LIMIT 300`;

export const RELATED_SERVICE_SQL = () => `
  SELECT x.id, x.title, x.price, x.category, x.subcategory, x.images, x."commerceProfileId",
         cp."displayName", cp.username, cp."photoUrl"
    FROM public.service_ad x
    JOIN public.commerce_profile cp ON cp.id = x."commerceProfileId"
   WHERE x.status = 'active'
     AND cp.status = 'active' AND cp."hiddenFromPublic" = false
     AND ${PUBLIC_SERVICE_AD('x')}
   ORDER BY x."createdAt" DESC
   LIMIT 300`;

/**
 * Image columns are TypeORM simple-array (comma-separated text). Raw SQL returns the text,
 * so this turns it into a list and keeps the first picture. Arrays pass through unchanged.
 */
export const firstImages = (images: unknown): string[] => {
  const list = Array.isArray(images)
    ? images.map((x) => String(x))
    : typeof images === 'string'
      ? images.split(',')
      : [];
  return list.map((x) => x.trim()).filter((x) => x.length > 0).slice(0, 1);
};
