import { Body, Controller, Get, Post, Query, UseGuards, Request } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OptionalJwtAuthGuard } from '../auth/optional-auth.guard';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Not, Repository } from 'typeorm';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  AiSearchParserService,
  ParsedSearchQuery,
} from '../ai/ai-search-parser.service';
import {
  AiSearchExplainerService,
  ExplainedSearch,
  SearchResultSummary,
} from '../ai/ai-search-explainer.service';
import { SearchIndexService } from './search-index.service';
import { SearchBackfillService } from './search-backfill.service';
import { normalizeSearchQuery } from './search-term-normalizer.util';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { Product } from '../products/entities/products.entity';
import { Classified } from '../classifieds/entities/classified.entity';
import { ServiceAd } from '../services/entities/service-ad.entity';
import { publicServiceAdWhere } from '../services/service-ad-visibility';
import { CommerceProfile, CommerceProfileStatus } from '../commerce-profiles/entities/commerce-profile.entity';
import { BusinessFeedItem, MomentVisibility } from '../business/entities/business-feed-item.entity';
import { TransportRoute } from '../transport/entities/transport-route.entity';

// The AI "front door" — one endpoint the frontend's unified search bar hits
// before it knows which domain (product/classified/service/transport) to
// route to.
@Controller('search')
export class SearchController {
  constructor(
    private aiSearchParser: AiSearchParserService,
    private aiSearchExplainer: AiSearchExplainerService,
    private searchIndex: SearchIndexService,
    private searchBackfill: SearchBackfillService,
    @InjectRepository(Product) private productRepo: Repository<Product>,
    @InjectRepository(Classified) private classifiedRepo: Repository<Classified>,
    @InjectRepository(ServiceAd) private serviceAdRepo: Repository<ServiceAd>,
    @InjectRepository(CommerceProfile) private profileRepo: Repository<CommerceProfile>,
    @InjectRepository(BusinessFeedItem) private momentRepo: Repository<BusinessFeedItem>,
    @InjectRepository(TransportRoute) private routeRepo: Repository<TransportRoute>,
    private readonly dataSource: DataSource,
  ) {}

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('intent')
  async getIntent(@Query('q') q: string): Promise<ParsedSearchQuery> {
    if (!q?.trim()) {
      return {
        domain: 'all',
        keywords: '',
        category: null,
        minPrice: null,
        maxPrice: null,
        fromCity: null,
        toCity: null,
      };
    }
    try {
      return await this.aiSearchParser.parse(q.trim());
    } catch {
      // AI unavailable/errored — fail open with an unfiltered "all" intent
      // so the frontend can still fall back to its own plain search.
      return {
        domain: 'all',
        keywords: q.trim(),
        category: null,
        minPrice: null,
        maxPrice: null,
        fromCity: null,
        toCity: null,
      };
    }
  }

  // The conversational half of search — called AFTER the frontend has
  // already fetched real results, so it can talk about what was actually
  // found instead of just routing to it. Fails open to an empty response
  // (no banner shown) rather than an error, same as getIntent() above —
  // this is a "nice to have" layer on top of search, never load-bearing.
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('explain')
  async explain(
    @Body() body: { q: string; resultSummary: SearchResultSummary },
  ): Promise<ExplainedSearch> {
    if (!body?.q?.trim() || !body.resultSummary) {
      return { summary: '', suggestions: [] };
    }
    try {
      return await this.aiSearchExplainer.explain(
        body.q.trim(),
        body.resultSummary,
      );
    } catch {
      return { summary: '', suggestions: [] };
    }
  }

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

  // Deterministic keyword search for public Moments. Semantic search stays additive:
  // missing embeddings or an unavailable AI provider must not make Moments disappear.
  // Community discussions are returned by /search/communities to avoid duplicate cards.
  @UseGuards(ThrottlerGuard, OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('moments')
  async searchMoments(@Query('q') q: string, @Request() req): Promise<any[]> {
    const query = String(q || '').trim().slice(0, 120);
    if (query.length < 2) return [];
    const viewerId = Number(req?.user?.id || 0);
    const patterns = normalizeSearchQuery(query).patterns;
    const rows = await this.dataSource.query(
      `SELECT f.id, f.title, f.body, f."imageUrl", f.category, f."locationLabel",
              f.intent::text AS intent, f."createdAt", f.price
         FROM public.business_feed_item f
        WHERE f."communityId" IS NULL AND f."isActive" = true
          AND f.status::text = 'published' AND f.visibility::text = 'public'
          AND (LOWER(f.title) LIKE ANY($1::text[]) OR LOWER(f.body) LIKE ANY($1::text[]) OR LOWER(f.category) LIKE ANY($1::text[]) OR LOWER(f."locationLabel") LIKE ANY($1::text[]))
          AND NOT EXISTS (
            SELECT 1 FROM public.commerce_profile hp
             WHERE hp.id = f."commerceProfileId" AND hp."hiddenFromPublic" = true
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.profile_mute pm
             WHERE pm."userId" = $2
               AND (pm."mutedProfileId" = f."commerceProfileId"
                    OR (f."commerceProfileId" IS NULL AND pm."mutedUserId" = f."businessId"))
          )
        ORDER BY f."createdAt" DESC
        LIMIT 30`, [patterns, viewerId]);
    return rows.map((row: any) => ({
      ...row,
      _type: 'moment',
      intentRef: { entityType: 'moment', entityId: Number(row.id), destination: 'Home' },
    }));
  }

  // First-class community discovery. Only active communities are returned; request-only
  // communities and their discussions are visible only to active members. Open-community
  // discussions must be published, active and public, matching the community feed rules.
  @UseGuards(ThrottlerGuard, OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('communities')
  async searchCommunities(@Query('q') q: string, @Request() req): Promise<any> {
    const query = String(q || '').trim().slice(0, 120);
    if (query.length < 2) return { communities: [], discussions: [] };
    const viewerId = Number(req?.user?.id || 0);
    const patterns = normalizeSearchQuery(query).patterns;
    const communities = await this.dataSource.query(
      `SELECT c.id, c.name, c.purpose, c."topicKey", c."memberCount", c."joinPolicy"
         FROM public.community c
        WHERE c.status = 'active'
          AND (LOWER(c.name) LIKE ANY($1::text[]) OR LOWER(c.purpose) LIKE ANY($1::text[]) OR LOWER(c."topicKey") LIKE ANY($1::text[]))
          AND (c."joinPolicy" = 'open' OR EXISTS (
            SELECT 1 FROM public.community_member cm
             WHERE cm."communityId" = c.id AND cm."userId" = $2 AND cm.status = 'active'
          ))
        ORDER BY c."memberCount" DESC, c."createdAt" DESC
        LIMIT 20`, [patterns, viewerId]);
    const discussions = await this.dataSource.query(
      `SELECT f.id, f.title, f.body, f."imageUrl", f."createdAt", f.intent::text AS intent,
              f."communityId" AS "communityId", c.name AS "communityName", c."topicKey" AS "topicKey"
         FROM public.business_feed_item f
         JOIN public.community c ON c.id = f."communityId"
        WHERE c.status = 'active' AND f."isActive" = true AND f.status::text = 'published'
          AND f.visibility::text = 'public'
          AND NOT EXISTS (
            SELECT 1 FROM public.commerce_profile hp
             WHERE hp.id = f."commerceProfileId" AND hp."hiddenFromPublic" = true
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.profile_mute pm
             WHERE pm."userId" = $2
               AND (pm."mutedProfileId" = f."commerceProfileId"
                    OR (f."commerceProfileId" IS NULL AND pm."mutedUserId" = f."businessId"))
          )
          AND (LOWER(f.title) LIKE ANY($1::text[]) OR LOWER(f.body) LIKE ANY($1::text[])
               OR LOWER(c.name) LIKE ANY($1::text[]) OR LOWER(c.purpose) LIKE ANY($1::text[])
               OR LOWER(c."topicKey") LIKE ANY($1::text[]))
          AND (c."joinPolicy" = 'open' OR EXISTS (
            SELECT 1 FROM public.community_member cm
             WHERE cm."communityId" = c.id AND cm."userId" = $2 AND cm.status = 'active'
          ))
        ORDER BY f."createdAt" DESC
        LIMIT 30`, [patterns, viewerId]);
    return {
      communities: communities.map((row: any) => ({ ...row, _type: 'community', intentRef: { entityType: 'community', entityId: Number(row.id), destination: `Community-${row.id}` } })),
      discussions: discussions.map((row: any) => ({ ...row, _type: 'community_post', intentRef: { entityType: 'moment', entityId: Number(row.id), destination: 'Home' } })),
    };
  }

  // Meaning-based search — catches matches keyword search structurally
  // cannot (a query in one language/wording against content in another,
  // or content whose relevant text lives in a profile's bio rather than a
  // listing's own title/description). Always additive on the frontend,
  // never a replacement for the keyword search built earlier — fails open
  // to [] on any error (extension unavailable, no API key, etc.).
  @UseGuards(ThrottlerGuard, OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('semantic')
  async semantic(@Query('q') q: string, @Request() req): Promise<any[]> {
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
      const viewerId = Number(req?.user?.id || 0);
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

  // Admin-only, idempotent — catches up content that existed before
  // semantic search did. Safe to re-run.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/backfill-embeddings')
  runEmbeddingBackfill() {
    return this.searchBackfill.run();
  }
}
