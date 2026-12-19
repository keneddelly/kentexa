import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { CommerceProfile, CommerceProfileStatus, CommerceProfileType } from '../commerce-profiles/entities/commerce-profile.entity';
import { Product } from '../products/entities/products.entity';
import { Classified, ClassifiedStatus } from '../classifieds/entities/classified.entity';
import { ServiceAd, ServiceStatus } from '../services/entities/service-ad.entity';
import { PUBLIC_SERVICE_AD } from '../services/service-ad-visibility';
import { MomentStatus, MomentVisibility } from '../business/entities/business-feed-item.entity';
import { cleanMentionInputs, MentionInput, MentionKind, rangesOverlap } from './mentions';

export type MentionSuggestion = { kind: MentionKind; entityId: number; title: string; subtitle: string };

/**
 * @mentions (owner approved 2026-12-14). Search for the composer's @ list, and a check on every
 * mention the composer sends. Only what a stranger can see today is mentionable: public profiles,
 * available products, active listings and services, published series, public posts, active communities.
 */
@Injectable()
export class MentionsService {
  constructor(
    @InjectRepository(CommerceProfile) private readonly profiles: Repository<CommerceProfile>,
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(Classified) private readonly classifieds: Repository<Classified>,
    @InjectRepository(ServiceAd) private readonly services: Repository<ServiceAd>,
    private readonly db: DataSource,
  ) {}

  async search(query: string): Promise<MentionSuggestion[]> {
    const term = String(query || '').trim().replace(/[%_\\]/g, (c) => `\\${c}`).slice(0, 60);
    if (!term) return [];
    const pattern = `%${term}%`;
    // Raw SQL rows are untyped; each part is checked by its own query.
    const safe = (p: Promise<any>): Promise<any[]> => p.catch(() => []);
    const [profiles, products, services, classifieds, series, posts, communities] = await Promise.all([
      safe(this.profiles.createQueryBuilder('cp')
        .where('(cp."displayName" ILIKE :p OR cp.username ILIKE :p)', { p: pattern })
        .andWhere('cp.status = :active', { active: CommerceProfileStatus.ACTIVE })
        .andWhere('cp."hiddenFromPublic" = false')
        .andWhere('cp.type IN (:...types)', { types: [CommerceProfileType.PERSONAL, CommerceProfileType.BUSINESS] })
        .select(['cp.id', 'cp.type', 'cp.displayName', 'cp.username']).take(4).getMany()),
      safe(this.products.createQueryBuilder('p')
        .where('p.name ILIKE :p', { p: pattern })
        .andWhere('p."isAvailable" = true').andWhere('p."availableOnline" = true').andWhere('p.stock > 0')
        .select(['p.id', 'p.name']).take(4).getMany()),
      safe(this.services.createQueryBuilder('s')
        .where('s.title ILIKE :p', { p: pattern })
        .andWhere('s.status = :active', { active: ServiceStatus.ACTIVE })
        .andWhere(PUBLIC_SERVICE_AD('s'))
        .select(['s.id', 's.title']).take(4).getMany()),
      safe(this.classifieds.createQueryBuilder('c')
        .where('c.title ILIKE :p', { p: pattern })
        .andWhere('c.status = :active', { active: ClassifiedStatus.ACTIVE })
        .select(['c.id', 'c.title']).take(4).getMany()),
      safe(this.db.query(
        `SELECT s.id, s.title FROM public.content_series s
          WHERE s.status = 'published' AND s.title ILIKE $1
          ORDER BY s."publishedAt" DESC NULLS LAST LIMIT 4`, [pattern])),
      safe(this.db.query(
        `SELECT x.id, x.title FROM public.business_feed_item x
          WHERE x.status = $1 AND x.visibility = $2 AND (x.title ILIKE $3 OR x.body ILIKE $3)
          ORDER BY x."createdAt" DESC LIMIT 4`, [MomentStatus.PUBLISHED, MomentVisibility.PUBLIC, pattern])),
      safe(this.db.query(
        `SELECT c.id, c.name FROM public.community c
          WHERE c.status = 'active' AND c.name ILIKE $1 LIMIT 4`, [pattern])),
    ]);
    const out: MentionSuggestion[] = [];
    for (const p of profiles) out.push({ kind: 'profile', entityId: Number(p.id), title: p.displayName || p.username || '', subtitle: p.type === CommerceProfileType.BUSINESS ? 'Biashara' : 'Mtu' });
    for (const p of products) out.push({ kind: 'product', entityId: Number(p.id), title: p.name, subtitle: 'Bidhaa' });
    for (const s of services) out.push({ kind: 'service', entityId: Number(s.id), title: s.title, subtitle: 'Huduma' });
    for (const c of classifieds) out.push({ kind: 'listing', entityId: Number(c.id), title: c.title, subtitle: 'Tangazo' });
    for (const s of series) out.push({ kind: 'series', entityId: Number(s.id), title: s.title, subtitle: 'Mfululizo' });
    for (const x of posts) out.push({ kind: 'post', entityId: Number(x.id), title: String(x.title || '').slice(0, 80), subtitle: 'Chapisho' });
    for (const c of communities) out.push({ kind: 'community', entityId: Number(c.id), title: c.name, subtitle: 'Jumuiya' });
    return out.filter((s) => s.title.trim());
  }

  /**
   * Checks each mention the composer sent: the text must still read exactly as sent, and the
   * thing must be visible right now. Returns references shaped like the automatic ones.
   */
  async resolve(text: string, raw: unknown): Promise<Record<string, any>[]> {
    const refs: Record<string, any>[] = [];
    for (const mention of cleanMentionInputs(raw)) {
      if (text.slice(mention.startOffset, mention.endOffset) !== mention.matchedText) continue;
      if (refs.some((r) => rangesOverlap(r as any, mention))) continue;
      const target = await this.lookup(mention).catch(() => null);
      if (!target) continue;
      refs.push({
        ...target,
        matchedText: mention.matchedText,
        startOffset: mention.startOffset,
        endOffset: mention.endOffset,
        source: 'mention',
        confidence: 1,
      });
    }
    return refs;
  }

  private async lookup(m: MentionInput): Promise<Record<string, any> | null> {
    const id = m.entityId;
    switch (m.kind) {
      case 'profile': {
        const cp = await this.profiles.findOne({ where: { id } });
        if (!cp || cp.status !== CommerceProfileStatus.ACTIVE || cp.hiddenFromPublic
          || ![CommerceProfileType.PERSONAL, CommerceProfileType.BUSINESS].includes(cp.type)) return null;
        const personal = cp.type === CommerceProfileType.PERSONAL;
        return {
          entityType: personal ? 'user' : 'business',
          entityId: personal ? cp.ownerId : cp.id,
          navigationOwnerId: cp.ownerId,
          profileId: cp.id,
        };
      }
      case 'product': {
        const p = await this.products.createQueryBuilder('p').where('p.id = :id', { id })
          .andWhere('p."isAvailable" = true').andWhere('p."availableOnline" = true').andWhere('p.stock > 0')
          .select(['p.id']).getOne();
        return p ? { entityType: 'product', entityId: id, navigationOwnerId: null } : null;
      }
      case 'service': {
        const s = await this.services.createQueryBuilder('s').where('s.id = :id', { id })
          .andWhere('s.status = :active', { active: ServiceStatus.ACTIVE }).andWhere(PUBLIC_SERVICE_AD('s'))
          .select(['s.id']).getOne();
        return s ? { entityType: 'service', entityId: id, navigationOwnerId: null } : null;
      }
      case 'listing': {
        const c = await this.classifieds.createQueryBuilder('c').where('c.id = :id', { id })
          .andWhere('c.status = :active', { active: ClassifiedStatus.ACTIVE }).select(['c.id']).getOne();
        return c ? { entityType: 'listing', entityId: id, navigationOwnerId: null } : null;
      }
      case 'series': {
        const [s] = await this.db.query(`SELECT s.id, s."ownerUserId" FROM public.content_series s WHERE s.id = $1 AND s.status = 'published'`, [id]);
        return s ? { entityType: 'series', entityId: id, navigationOwnerId: Number(s.ownerUserId) || null } : null;
      }
      case 'post': {
        const [x] = await this.db.query(
          `SELECT x.id, cp."ownerId" AS owner FROM public.business_feed_item x
            LEFT JOIN public.commerce_profile cp ON cp.id = x."commerceProfileId"
            WHERE x.id = $1 AND x.status = $2 AND x.visibility = $3`,
          [id, MomentStatus.PUBLISHED, MomentVisibility.PUBLIC]);
        return x ? { entityType: 'post', entityId: id, navigationOwnerId: Number(x.owner) || null } : null;
      }
      case 'community': {
        const [c] = await this.db.query(`SELECT c.id FROM public.community c WHERE c.id = $1 AND c.status = 'active'`, [id]);
        return c ? { entityType: 'community', entityId: id, navigationOwnerId: null } : null;
      }
      default:
        return null;
    }
  }
}
