import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, MoreThan, Not, Repository } from 'typeorm';
import { SearchIndexService } from './search-index.service';
import { Product } from '../products/entities/products.entity';
import { Classified } from '../classifieds/entities/classified.entity';
import { ServiceAd } from '../services/entities/service-ad.entity';
import { publicServiceAdWhere } from '../services/service-ad-visibility';
import { CommerceProfile, CommerceProfileStatus } from '../commerce-profiles/entities/commerce-profile.entity';
import { BusinessFeedItem, MomentVisibility } from '../business/entities/business-feed-item.entity';
import { TransportRoute } from '../transport/entities/transport-route.entity';

/** Shared semantic retrieval and live visibility enforcement for main search and Ester. */
@Injectable()
export class UnifiedSearchService {
  constructor(
    private readonly searchIndex: SearchIndexService,
    @InjectRepository(Product) private readonly productRepo: Repository<Product>,
    @InjectRepository(Classified) private readonly classifiedRepo: Repository<Classified>,
    @InjectRepository(ServiceAd) private readonly serviceAdRepo: Repository<ServiceAd>,
    @InjectRepository(CommerceProfile) private readonly profileRepo: Repository<CommerceProfile>,
    @InjectRepository(BusinessFeedItem) private readonly momentRepo: Repository<BusinessFeedItem>,
    @InjectRepository(TransportRoute) private readonly routeRepo: Repository<TransportRoute>,
    private readonly dataSource: DataSource,
  ) {}

  private intentResult(entityType: string, row: any, score?: number) {
    const id = Number(row.id);
    const base: any = { ...row, _type: entityType, _score: score, intentRef: { entityType, entityId: id } };
    switch (entityType) {
      case 'product':
        return { ...base, intentRef: { ...base.intentRef, destination: `ProductDetail-${id}`, actions: ['view', 'message', 'buy'] } };
      case 'classified':
        return { ...base, intentRef: { ...base.intentRef, destination: `ClassifiedDetail-${id}`, actions: ['view', 'message'] } };
      case 'service':
        return { ...base, intentRef: { ...base.intentRef, destination: `ServiceDetail-${id}`, actions: ['view', 'message', 'request_service'] } };
      case 'profile':
        return { ...base, intentRef: { ...base.intentRef, destination: `CommerceProfile-${row.ownerId}`, commerceProfileId: id, actions: ['view', 'follow', 'message'] } };
      case 'moment':
        return { ...base, intentRef: { ...base.intentRef, destination: 'Home', actions: ['view', 'save', 'comment', 'share'] } };
      case 'transport_route':
        return { ...base, intentRef: { ...base.intentRef, destination: 'Search', actions: ['view', 'send_shipment'] } };
      default:
        return base;
    }
  }

  async semanticSearch(q: string, viewerId = 0): Promise<any[]> {
    if (!q?.trim()) return [];
    try {
      const matches = await this.searchIndex.similaritySearch(q.trim());
      if (!matches.length) return [];

      const idsByType: Record<string, number[]> = {};
      for (const m of matches) {
        (idsByType[m.entityType] ||= []).push(m.entityId);
      }
      const scoreOf = new Map(
        matches.map((m) => [`${m.entityType}:${m.entityId}`, m.score]),
      );

      const [products, classifieds, services, profiles, moments, transportRoutes] = await Promise.all([
        idsByType.product?.length
          // Sold out (stock 0) and unavailable products are never shown to buyers.
          ? this.productRepo.find({ where: { id: In(idsByType.product), isAvailable: true, availableOnline: true, stock: MoreThan(0) } })
          : [],
        idsByType.classified?.length
          ? this.classifiedRepo.find({ where: { id: In(idsByType.classified) } })
          : [],
        idsByType.service?.length
          ? this.serviceAdRepo.find({ where: publicServiceAdWhere({ id: In(idsByType.service) }) })
          : [],
        idsByType.profile?.length
          // Training offices and waiting (PENDING) profiles never appear.
          ? this.profileRepo.find({ where: { id: In(idsByType.profile), hiddenFromPublic: false, status: Not(CommerceProfileStatus.PENDING) } })
          : [],
        idsByType.moment?.length
          // A followers-only post is never a search result (phase A), even if it was indexed before.
          ? this.momentRepo.find({ where: { id: In(idsByType.moment), isActive: true, visibility: MomentVisibility.PUBLIC } })
          : [],
        idsByType.transport_route?.length
          ? this.routeRepo.find({ where: { id: In(idsByType.transport_route), isActive: true } })
          : [],
      ]);

      // Semantic embeddings are shared across public and community posts. Re-check
      // viewer-specific visibility at retrieval time so stale embeddings can never
      // expose hidden profiles, muted publishers, or request-only community posts.
      const permittedMomentIds = moments.length
        ? new Set((await this.dataSource.query(
            `SELECT f.id
               FROM public.business_feed_item f
               LEFT JOIN public.community c ON c.id = f."communityId"
              WHERE f.id = ANY($1::int[])
                AND f."isActive" = true
                AND f.visibility::text = 'public'
                AND (f."communityId" IS NULL OR c."joinPolicy" = 'open' OR EXISTS (
                  SELECT 1 FROM public.community_member cm
                   WHERE cm."communityId" = f."communityId"
                     AND cm."userId" = $2 AND cm.status = 'active'
                ))
                AND NOT EXISTS (
                  SELECT 1 FROM public.commerce_profile hp
                   WHERE hp.id = f."commerceProfileId" AND hp."hiddenFromPublic" = true
                )
                AND NOT EXISTS (
                  SELECT 1 FROM public.profile_mute pm
                   WHERE pm."userId" = $2
                     AND (pm."mutedProfileId" = f."commerceProfileId"
                          OR (f."commerceProfileId" IS NULL AND pm."mutedUserId" = f."businessId"))
                )`,
            [moments.map((m) => Number(m.id)), viewerId],
          )).map((row: any) => Number(row.id)))
        : new Set<number>();
      const visibleMoments = (moments as any[]).filter((m) => permittedMomentIds.has(Number(m.id)));

      return [
        ...products.map((p) => this.intentResult('product', p, scoreOf.get(`product:${p.id}`))),
        ...classifieds.map((c) => this.intentResult('classified', c, scoreOf.get(`classified:${c.id}`))),
        ...services.map((svc) => this.intentResult('service', svc, scoreOf.get(`service:${svc.id}`))),
        ...profiles.map((pr) => this.intentResult('profile', pr, scoreOf.get(`profile:${pr.id}`))),
        ...visibleMoments.map((m) => this.intentResult('moment', m, scoreOf.get(`moment:${m.id}`))),
        ...transportRoutes.map((route) => this.intentResult('transport_route', route, scoreOf.get(`transport_route:${route.id}`))),
      ].sort((a, b) => (b._score || 0) - (a._score || 0));
    } catch {
      return [];
    }
  }
}
