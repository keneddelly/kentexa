import { BadRequestException } from '@nestjs/common';
import {
  FeedItemType, MomentActionType, MomentIntent, MomentUrgencyLevel, MomentVisibility,
} from '../business/entities/business-feed-item.entity';

/**
 * Checks a feed publish request before anything is saved (Social Engagement phase A).
 * `POST /feed/publish` used to take any body (`dto: any`): an unknown type, intent or
 * visibility, or a huge text, reached the database. Enum fields must be known values;
 * text has an upper bound; numbers must be numbers. Messages are in simple Swahili.
 * Internal callers (product and service Moments) pass the same check.
 */
export const PUBLISH_LIMITS = Object.freeze({ title: 300, body: 5000, category: 120, label: 200 });

/** Home Feed phase D (owner approved 2026-11-02): what a person writes in the composer. */
// Moments: up to 5 photos (swipeable carousel). Owner 2026-11-16: a post's text up to 3,000 characters (was 500). A Moment repeats its text as
// its title, so a Moment's title follows the same limit.
export const COMPOSER_LIMITS = Object.freeze({ text: 3000, photos: 10, editMinutes: 15 });
// Makala (owner approved 2026-11-16): a title of its own up to 150, the text up to 20,000, a cover
// and up to 4 photos inside (5 in all).
export const ARTICLE_LIMITS = Object.freeze({ title: 150, text: 20000, photos: 5 });
const isArticle = (dto: any) => dto?.intent === 'article';

const oneOf = (value: unknown, allowed: object, field: string) => {
  if (value === undefined || value === null || value === '') return;
  if (!Object.values(allowed).includes(value as any)) {
    throw new BadRequestException(`Thamani ya "${field}" haitambuliki.`);
  }
};
const text = (value: unknown, max: number, field: string) => {
  if (value === undefined || value === null) return;
  if (typeof value !== 'string') throw new BadRequestException(`"${field}" lazima iwe maandishi.`);
  if (value.length > max) throw new BadRequestException(`"${field}" ni ndefu mno (herufi ${max} zaidi).`);
};
const num = (value: unknown, field: string) => {
  if (value === undefined || value === null || value === '') return;
  if (!Number.isFinite(Number(value)) || Number(value) < 0) throw new BadRequestException(`"${field}" lazima iwe namba.`);
};
const date = (value: unknown, field: string) => {
  if (value === undefined || value === null || value === '') return;
  if (Number.isNaN(Date.parse(String(value)))) throw new BadRequestException(`"${field}" si tarehe sahihi.`);
};

export function assertPublishInput(dto: any): void {
  if (!dto || typeof dto !== 'object') throw new BadRequestException('Chapisho halina maudhui.');
  if (!dto.type) throw new BadRequestException('Chagua aina ya chapisho.');
  oneOf(dto.type, FeedItemType, 'type');
  oneOf(dto.intent, MomentIntent, 'intent');
  oneOf(dto.actionType, MomentActionType, 'actionType');
  oneOf(dto.urgencyLevel, MomentUrgencyLevel, 'urgencyLevel');
  oneOf(dto.visibility, MomentVisibility, 'visibility');
  // Smart Post (owner 2026-11-09): new posts are for everyone or for followers. 'limited' stays
  // readable on old rows (treated like followers) but is not offered for new ones.
  if (dto.visibility === MomentVisibility.LIMITED) throw new BadRequestException('Chagua "Wote" au "Wanaofuata".');
  if (typeof dto.title !== 'string' || !dto.title.trim()) throw new BadRequestException('Andika kitu kwenye chapisho.');
  // A Moment's title is its text repeated (see COMPOSER_LIMITS); other kinds keep a short title.
  text(dto.title, isArticle(dto) ? ARTICLE_LIMITS.title : dto.type === FeedItemType.MOMENT ? COMPOSER_LIMITS.text : PUBLISH_LIMITS.title, 'title');
  text(dto.body, isArticle(dto) ? ARTICLE_LIMITS.text : PUBLISH_LIMITS.body, 'body');
  text(dto.imageUrl, 2000, 'imageUrl');
  text(dto.category, PUBLISH_LIMITS.category, 'category');
  text(dto.ctaLabel, PUBLISH_LIMITS.label, 'ctaLabel');
  text(dto.linkedEntityType, 40, 'linkedEntityType');
  for (const f of ['locationRegion', 'locationDistrict', 'locationWard', 'locationLabel', 'availabilityStatus']) {
    text(dto[f], PUBLISH_LIMITS.label, f);
  }
  assertMedia(dto.media, isArticle(dto) ? ARTICLE_LIMITS.photos : COMPOSER_LIMITS.photos);
  num(dto.price, 'price');
  num(dto.linkedEntityId, 'linkedEntityId');
  num(dto.commerceProfileId, 'commerceProfileId');
  date(dto.expiresAt, 'expiresAt');
  date(dto.startsAt, 'startsAt');
}

/** Photos in posts come from Kentexa's own upload (Cloudinary). Any other absolute address is refused. */
const TRUSTED_MEDIA_HOSTS = ['res.cloudinary.com'];

export function assertTrustedMediaUrl(raw: string): void {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return; // a relative path resolves to Kentexa itself
  }
  if (url.protocol !== 'https:' || !TRUSTED_MEDIA_HOSTS.includes(url.hostname)) {
    throw new BadRequestException('Picha lazima ipakiwe kupitia Kentexa.');
  }
}

/** Up to COMPOSER_LIMITS.photos photos for a Moment (a Makala: a cover and ARTICLE_LIMITS.photos inside), each a URL with an optional width and height. */
export function assertMedia(media: unknown, max: number = COMPOSER_LIMITS.photos): void {
  if (media === undefined || media === null) return;
  if (!Array.isArray(media)) throw new BadRequestException('Picha hazikutumwa vizuri.');
  if (media.length > max) throw new BadRequestException(`Picha zisizidi ${max}.`);
  for (const m of media) {
    if (!m || typeof m !== 'object' || typeof (m as any).url !== 'string' || !(m as any).url.trim()) {
      throw new BadRequestException('Kila picha lazima iwe na anwani yake.');
    }
    text((m as any).url, 2000, 'media.url');
    assertTrustedMediaUrl((m as any).url);
    num((m as any).width, 'media.width');
    num((m as any).height, 'media.height');
  }
}

/** Only the photo fields that are stored: url, width, height (anything else is dropped). */
export const cleanMedia = (media: any): { url: string; width: number | null; height: number | null }[] | null =>
  Array.isArray(media) && media.length
    ? media.map((m) => ({
        url: String(m.url).trim(),
        width: Number.isFinite(Number(m.width)) && Number(m.width) > 0 ? Math.round(Number(m.width)) : null,
        height: Number.isFinite(Number(m.height)) && Number(m.height) > 0 ? Math.round(Number(m.height)) : null,
      }))
    : null;

/**
 * The text a person types in the composer: up to 3,000 characters (owner 2026-11-16, was 500).
 * Checked on the person's own publish and edit only; listings that post themselves keep the
 * general limits.
 */
export function assertComposerText(dto: { title?: unknown; body?: unknown; intent?: unknown }): void {
  // Makala: a title up to 150 and the text up to 20,000 (owner approved 2026-11-16).
  const limits = isArticle(dto)
    ? { title: ARTICLE_LIMITS.title, body: ARTICLE_LIMITS.text }
    : { title: COMPOSER_LIMITS.text, body: COMPOSER_LIMITS.text };
  for (const f of ['title', 'body'] as const) {
    const v = dto?.[f];
    if (typeof v === 'string' && v.length > limits[f]) {
      throw new BadRequestException(f === 'title' && isArticle(dto)
        ? `Kichwa kisizidi herufi ${limits.title}.`
        : `Maandishi yasizidi herufi ${limits[f].toLocaleString('en-US')}.`);
    }
  }
}
