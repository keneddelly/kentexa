/**
 * FeedService — Commerce feed with CVS algorithm
 * Place at: src/feed/feed.service.ts
 */
import { Injectable, Logger, Optional, ForbiddenException, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { RoleContext } from '../role-context/role-context.types';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In, Brackets } from 'typeorm';
import { HashtagService, momentTagText } from './hashtag.service';
import {
  BusinessFeedItem,
  FeedItemType,
  MomentIntent,
  MomentStatus,
  MomentVisibility,
} from '../business/entities/business-feed-item.entity';
import { assertPublishInput, assertComposerText, assertMedia, cleanMedia, COMPOSER_LIMITS, ARTICLE_LIMITS } from './publish-input';
import {
  PostEngagement,
  EngagementType,
  CVS_WEIGHTS,
} from './entities/post-engagement.entity';
import { PostComment } from './entities/post-comment.entity';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { User } from '../users/entities/user.entity';
import { Business } from '../business/entities/business.entity';
import { Classified } from '../classifieds/entities/classified.entity';
import { ServiceAd, ServiceStatus } from '../services/entities/service-ad.entity';
import { PUBLIC_SERVICE_AD } from '../services/service-ad-visibility';
import { Product } from '../products/entities/products.entity';
import { TransportRoute } from '../transport/entities/transport-route.entity';
import { ProviderAvailability } from '../transport/entities/provider-availability.entity';
import { CommerceProfile, CommerceProfileType, CommerceProfileStatus } from '../commerce-profiles/entities/commerce-profile.entity';
import { momentActorFields } from '../commerce-profiles/moment-actor';
import { CommerceProfileScopeService } from '../commerce-profiles/commerce-profile-scope.service';
import { CommerceProfilesService } from '../commerce-profiles/commerce-profiles.service';
import { ProviderStatus } from '../transport/entities/transport-provider.entity';
import { SellerStatus } from '../seller/entities/seller-profile.entity';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';
import type { ComposerEvent } from './composer-events';
import { stripLegacyPriceOverlay } from './utils/strip-legacy-overlay.util';
import { SearchIndexService } from '../search/search-index.service';
import { PostViewsService } from './post-views.service';
import { NOT_FROM_HIDDEN_PROFILE, NOT_MUTED_BY_VIEWER, VISIBLE_TO_VIEWER } from '../commerce-profiles/public-visibility';
import { recognizeInlineEntities, InlineEntityCandidate } from './inline-entity-recognition';
import { buildTopicQuery, topicSuggestionsEnabled, TOPIC_SUGGESTION_LIMIT, TOPIC_SUGGESTION_MIN_SCORE } from './topic-suggestions';
import { IdentityVerificationStatus } from '../identity/entities/identity-profile.entity';
import { TopicsService } from './topics.service';

export type FeedFilter =
  | 'for_you'
  | 'following'
  | 'nearby'
  | 'products'
  | 'services'
  | 'transport'
  | 'businesses'
  | 'trending';

// Moment spec (2026-08) — every row created before `intent` existed (and
// any new row whose creator didn't pick one explicitly) still needs a
// sensible intent for the frontend to branch on. Pure mapping, never
// written back to old rows — applied at read time in formatPosts() and
// getMomentStories() below, and used at publish() time when the caller
// doesn't send an explicit intent.
export function deriveIntent(type: FeedItemType): MomentIntent {
  switch (type) {
    case FeedItemType.NEW_PRODUCT:
    case FeedItemType.RESTOCK:
    case FeedItemType.NEW_SERVICE:
      return MomentIntent.SELL_AVAILABLE;
    case FeedItemType.DISCOUNT:
      return MomentIntent.OFFER;
    case FeedItemType.ANNOUNCEMENT:
    case FeedItemType.DELIVERY_INFO:
      return MomentIntent.ANNOUNCEMENT;
    case FeedItemType.LOOKING_FOR:
      return MomentIntent.NEED;
    case FeedItemType.MOMENT:
    default:
      return MomentIntent.UPDATE;
  }
}

/** A post everyone may see: no visibility set (older rows) or 'public'. */
export const isPublicPost = (item: { visibility?: MomentVisibility | string | null }): boolean =>
  !item.visibility || item.visibility === MomentVisibility.PUBLIC;

@Injectable()
export class FeedService {
  private readonly logger = new Logger(FeedService.name);

  constructor(
    @InjectRepository(BusinessFeedItem)
    private feedRepo: Repository<BusinessFeedItem>,
    @InjectRepository(PostEngagement)
    private engageRepo: Repository<PostEngagement>,
    @InjectRepository(PostComment) private commentRepo: Repository<PostComment>,
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(Classified)
    private classifiedRepo: Repository<Classified>,
    @InjectRepository(ServiceAd) private serviceAdRepo: Repository<ServiceAd>,
    @InjectRepository(Product) private productRepo: Repository<Product>,
    @InjectRepository(TransportRoute)
    private routeRepo: Repository<TransportRoute>,
    @InjectRepository(ProviderAvailability)
    private availabilityRepo: Repository<ProviderAvailability>,
    @InjectRepository(CommerceProfile)
    private commerceProfileRepo: Repository<CommerceProfile>,
    private readonly notifService: InAppNotificationService,
    private readonly profileScope: CommerceProfileScopeService,
    private readonly commerceProfiles: CommerceProfilesService,
    private readonly activityEvents: ActivityEventService,
    private readonly searchIndex: SearchIndexService,
    // Hashtags (owner 2026-11-15). Optional so hand-built test services keep working.
    @Optional() private readonly hashtags?: HashtagService,
    // Post views on a profile's own list (owner 2026-11-17: the eye showed no number there).
    @Optional() private readonly postViews?: PostViewsService,
    @Optional() @InjectRepository(Business) private readonly businessRepo?: Repository<Business>,
    @Optional() private readonly topics?: TopicsService,
  ) {}

  private async resolveExplicitMentions(text: string, mentions: any[] = []): Promise<Record<string, any>[]> {
    if (!text || !Array.isArray(mentions) || !mentions.length) return [];
    const resolved: Record<string, any>[] = [];
    for (const mention of mentions.slice(0, 20)) {
      if (!mention || !Number.isInteger(Number(mention.profileId))) continue;
      const startOffset = Number(mention.startOffset);
      const endOffset = Number(mention.endOffset);
      const matchedText = mention.matchedText;
      if (!Number.isInteger(startOffset) || !Number.isInteger(endOffset) || startOffset < 0
        || endOffset <= startOffset || endOffset > text.length || typeof matchedText !== 'string'
        || text.slice(startOffset, endOffset) !== matchedText || !matchedText.startsWith('@')) continue;
      const profile = await this.commerceProfileRepo.findOne({ where: { id: Number(mention.profileId) } });
      if (!profile || profile.status !== 'active' || profile.hiddenFromPublic
        || ![CommerceProfileType.PERSONAL, CommerceProfileType.BUSINESS].includes(profile.type)
        || matchedText !== `@${profile.username}`) continue;
      resolved.push({
        entityType: profile.type === CommerceProfileType.PERSONAL ? 'user' : 'business',
        entityId: profile.type === CommerceProfileType.PERSONAL ? profile.ownerId : profile.id,
        navigationOwnerId: profile.ownerId,
        profileId: profile.id,
        matchedText,
        startOffset,
        endOffset,
        source: 'mention',
        confidence: 1,
      });
    }
    return resolved;
  }

  private notifyExplicitMentions(item: BusinessFeedItem, references: Record<string, any>[]): void {
    if (!isPublicPost(item)) return; // followers-only mention delivery requires a verified follower check
    const recipients = new Map<number, number>();
    for (const reference of references) {
      if (reference.source !== 'mention' || !reference.navigationOwnerId || !reference.profileId) continue;
      const recipientId = Number(reference.navigationOwnerId);
      if (!recipientId || recipientId === Number(item.businessId)) continue;
      recipients.set(recipientId, Number(reference.profileId));
    }
    for (const [userId, profileId] of recipients) {
      this.notifService.notify({
        userId,
        type: 'mention' as any,
        title: 'Umetajwa kwenye chapisho',
        body: `${item.business?.name || 'Mtu'} amekutaja kwenye chapisho.`,
        actionPage: 'CommerceProfile',
        actionParam: `${item.businessId}-feed-${item.id}`,
        actionCommerceProfileId: (item as any).commerceProfileId || undefined,
      }).catch((err) => this.logger.warn('Mention notification failed: ' + err));
    }
  }

  /**
   * Resolve exact, public entity names against a Moment body. This is deliberately
   * fail-safe: recognition errors are logged and publishing continues without refs.
   */
  /**
   * Smart Post: related products, verified services and verified businesses for the post's topic.
   * Off unless TOPIC_SUGGESTIONS_ENABLED=true. Never blocks publishing. Eligibility is re-checked here.
   */
  private async resolveTopicSuggestions(topicKey: string | null | undefined, title: string | null | undefined): Promise<Record<string, any>[] | null> {
    if (!topicSuggestionsEnabled() || !topicKey) return null;
    try {
      const topic = (await this.topics?.list())?.find((t) => t.key === topicKey) ?? null;
      const query = buildTopicQuery({ title, topicLabel: topic?.label, topicNote: topic?.note, topicDescription: topic?.description });
      if (!query) return null;
      const matches = await this.searchIndex.similaritySearch(query, 60, TOPIC_SUGGESTION_MIN_SCORE);
      const ids = (type: string) => matches.filter((m) => m.entityType === type).map((m) => Number(m.entityId));
      const scoreOf = new Map(matches.map((m) => [`${m.entityType}:${Number(m.entityId)}`, Number(m.score)]));
      const scored = (type: string, id: number) => Number((scoreOf.get(`${type}:${id}`) ?? 0).toFixed(3));
      const found: Record<string, any>[] = [];

      // Products: public, available online, in stock.
      if (ids('product').length) {
        const rows: { id: number; name: string }[] = await this.productRepo.createQueryBuilder('p')
          .where('p.id IN (:...ids)', { ids: ids('product') })
          .andWhere('p."isAvailable" = true').andWhere('p."availableOnline" = true').andWhere('p.stock > 0')
          .select(['p.id', 'p.name']).getMany();
        for (const r of rows) found.push({ entityType: 'product', entityId: Number(r.id), name: r.name, navigationOwnerId: null, score: scored('product', Number(r.id)), reason: 'topic' });
      }

      // Services: KenteXa-verified, active, and public under the existing service rule.
      if (ids('service').length && this.serviceAdRepo) {
        const rows: { id: number; title: string }[] = await this.serviceAdRepo.createQueryBuilder('s')
          .where('s.id IN (:...ids)', { ids: ids('service') })
          .andWhere('s.status = :active', { active: ServiceStatus.ACTIVE })
          .andWhere('s."isVerified" = true')
          .andWhere(PUBLIC_SERVICE_AD('s'))
          .select(['s.id', 's.title']).getMany();
        for (const r of rows) found.push({ entityType: 'service', entityId: Number(r.id), name: r.title, navigationOwnerId: null, score: scored('service', Number(r.id)), reason: 'topic' });
      }

      // Businesses: public business profiles whose business is KenteXa-verified.
      if (ids('profile').length && this.businessRepo) {
        const profiles = await this.commerceProfileRepo.createQueryBuilder('cp')
          .where('cp.id IN (:...ids)', { ids: ids('profile') })
          .andWhere('cp.type = :business', { business: CommerceProfileType.BUSINESS })
          .andWhere('cp.status = :active', { active: CommerceProfileStatus.ACTIVE })
          .andWhere('cp."hiddenFromPublic" = false')
          .andWhere('cp."businessId" IS NOT NULL')
          .select(['cp.id', 'cp.displayName', 'cp.ownerId', 'cp.businessId']).getMany();
        const businessIds = profiles.map((p) => Number(p.businessId));
        const verified = new Set<number>(businessIds.length
          ? (await this.businessRepo.createQueryBuilder('b')
              .where('b.id IN (:...bids)', { bids: businessIds })
              .andWhere('b."businessVerificationStatus" = :verified', { verified: IdentityVerificationStatus.VERIFIED })
              .select(['b.id']).getMany()).map((b) => Number(b.id))
          : []);
        for (const p of profiles) {
          if (!verified.has(Number(p.businessId))) continue;
          found.push({ entityType: 'business', entityId: Number(p.id), name: p.displayName, navigationOwnerId: Number(p.ownerId), score: scored('profile', Number(p.id)), reason: 'topic' });
        }
      }

      return found.sort((a, b) => b.score - a.score).slice(0, TOPIC_SUGGESTION_LIMIT);
    } catch (error) {
      this.logger?.warn?.('Topic suggestions skipped: ' + error);
      return null;
    }
  }

  private async resolveInlineReferences(text: string): Promise<Record<string, any>[]> {
    if (!text?.trim()) return [];
    const tokens = [...new Set((text.match(/[\p{L}\p{N}][\p{L}\p{N}_-]{2,}/gu) || [])
      .map((t) => t.trim()).filter(Boolean))].slice(0, 30);
    if (!tokens.length) return [];
    const patterns = tokens.map((t) => `%${t}%`);
    const candidates: InlineEntityCandidate[] = [];
    const [businesses, profiles, products, listings, services] = await Promise.all([
      this.businessRepo ? this.businessRepo.createQueryBuilder('b')
        .innerJoin('public.commerce_profile', 'cp', 'cp."businessId" = b.id')
        .where('(b.legalName ILIKE ANY(:patterns) OR b.tradingName ILIKE ANY(:patterns) OR cp.displayName ILIKE ANY(:patterns) OR cp.username ILIKE ANY(:patterns))', { patterns })
        .andWhere('b.status = :active', { active: 'active' })
        .andWhere('cp.status = :profileActive', { profileActive: 'active' })
        .andWhere('cp."hiddenFromPublic" = false')
        .select('b.id', 'businessId').addSelect('b.legalName', 'legalName').addSelect('b.tradingName', 'tradingName')
        .addSelect('cp.id', 'profileId').addSelect('cp.ownerId', 'ownerId').addSelect('cp.displayName', 'profileDisplayName').addSelect('cp.username', 'username')
        .take(250).getRawMany() : Promise.resolve([]),
      this.commerceProfileRepo.createQueryBuilder('cp')
        .where('cp.displayName ILIKE ANY(:patterns) OR cp.username ILIKE ANY(:patterns)', { patterns })
        .andWhere('cp.status = :active', { active: 'active' })
        .andWhere('cp."hiddenFromPublic" = false')
        .andWhere('cp.type = :business', { business: CommerceProfileType.BUSINESS })
        .select(['cp.id', 'cp.ownerId', 'cp.displayName', 'cp.username']).take(250).getMany(),
      this.productRepo.createQueryBuilder('p')
        .where('p.name ILIKE ANY(:patterns) OR p.model ILIKE ANY(:patterns)', { patterns })
        .andWhere('p."isAvailable" = true').andWhere('p."availableOnline" = true').andWhere('p.stock > 0')
        .select(['p.id', 'p.name', 'p.model']).take(250).getMany(),
      this.classifiedRepo.createQueryBuilder('c').where('c.title ILIKE ANY(:patterns)', { patterns })
        .andWhere('c.status = :active', { active: 'active' }).select(['c.id', 'c.title']).take(250).getMany(),
      this.serviceAdRepo.createQueryBuilder('s').where('s.title ILIKE ANY(:patterns)', { patterns })
        .andWhere('s.status = :active', { active: 'active' }).andWhere(PUBLIC_SERVICE_AD('s'))
        .select(['s.id', 's.title', 's.subcategory']).take(250).getMany(),
    ]);
    for (const business of businesses) candidates.push({ entityType: 'business', entityId: business.profileId,
      name: business.profileDisplayName || business.tradingName || business.legalName,
      aliases: [business.tradingName, business.legalName, business.username ? `@${business.username}` : null].filter((alias) => alias && alias !== business.profileDisplayName),
      navigationOwnerId: business.ownerId, discoverable: true });
    for (const profile of profiles) candidates.push({ entityType: 'business', entityId: profile.id,
      name: profile.displayName || profile.username, aliases: profile.username ? [`@${profile.username}`] : [],
      navigationOwnerId: profile.ownerId, discoverable: true });
    for (const product of products) candidates.push({ entityType: 'product', entityId: product.id, name: product.name,
      aliases: product.model ? [product.model] : [], discoverable: true });
    for (const listing of listings) candidates.push({ entityType: 'listing', entityId: listing.id, name: listing.title, discoverable: true });
    for (const service of services) candidates.push({ entityType: 'service', entityId: service.id, name: service.title,
      aliases: service.subcategory ? [service.subcategory] : [], discoverable: true });
    return recognizeInlineEntities(text, candidates);
  }

  // ── Publish a post ────────────────────────────────────────────────────────
  async publish(
    sellerId: number,
    dto: {
      type: string;
      title: string;
      body?: string;
      imageUrl?: string;
      media?: { url: string; width?: number; height?: number }[];
      // Social Home: the post's topic (checked by the controller) and, for internal
      // callers only, that a listing published this Moment by itself.
      topic?: string | null;
      autoListing?: boolean;
      communityId?: number | null;
      linkedEntityType?: string;
      linkedEntityId?: number;
      ctaLabel?: string;
      expiresAt?: string;
      category?: string;
      price?: number;
      commerceProfileId?: number;
      intent?: string;
      actionType?: string;
      urgencyLevel?: string;
      availabilityStatus?: string;
      startsAt?: string;
      locationRegion?: string;
      locationDistrict?: string;
      locationWard?: string;
      locationLabel?: string;
      visibility?: string;
    },
    roleContext?: RoleContext,
    // Poll posts pass their poll here. It is saved before anyone is told about the post:
    // a failure here stops the publish, so followers never hear about a post with no poll.
    beforeAnnounce?: (item: BusinessFeedItem) => Promise<void>,
  ): Promise<BusinessFeedItem> {
    // Phase A: a publish body is checked before anything is saved (was `dto: any`, unchecked).
    assertPublishInput(dto);
    const intent =
      (dto.intent as MomentIntent) || deriveIntent(dto.type as FeedItemType);

    // Attributes the post to whichever profile was active when it was
    // published, so Kened's personal posts and Bishoo Intelligence
    // Systems' posts stop sharing one feed. Authorization is never
    // trusted from the client. Which check applies depends on intent
    // (Moment spec section 16-17): a commerce-flavored post (OFFER,
    // SELL_AVAILABLE) still requires canManageProducts — the same
    // permission product listings live behind, since it's presenting the
    // profile's stock/pricing. Everything else (UPDATE, NEED, REQUEST,
    // ANNOUNCEMENT, ACHIEVEMENT) only needs to confirm the caller is
    // actually authorized to act as this profile at all (owner or active
    // team member) — posting "we're open today" or "looking for a
    // supplier" was never a commerce-management action and shouldn't
    // need that specific permission, or the SELL capability, to say so.
    // I2B: for ANY resolved RoleContext (Personal or Business) the server-
    // resolved canonical actor is authoritative. A client commerceProfileId
    // that disagrees is rejected (never authorized merely because the account
    // manages that profile), and a context whose canonical public actor is
    // unresolved fails explicitly rather than accepting a client-selected
    // identity or saving an ambiguous Moment. Without a RoleContext (legacy
    // internal callers only) the previous client-supplied behavior remains.
    let requestedProfileId: number | null = dto.commerceProfileId ?? null;

    // Internal product auto-Moments do not carry the HTTP RoleContext because
    // ProductsService publishes them after the canonical Product write. For
    // that path the Product itself is the strongest actor authority: it was
    // already stamped from SellerScope/RoleContext at creation time. Re-read
    // that exact product profile here instead of trusting/falling back to the
    // owning User identity. Manual /feed/publish calls still use RoleContext
    // below and are unaffected.
    if (!roleContext?.identityType && dto.linkedEntityType === 'product' && dto.linkedEntityId) {
      const linkedProduct = await this.productRepo.findOne({
        where: { id: dto.linkedEntityId },
        relations: { seller: true },
      });
      if (
        linkedProduct?.seller?.id === sellerId &&
        linkedProduct.commerceProfileId
      ) {
        requestedProfileId = linkedProduct.commerceProfileId;
      }
    }

    if (roleContext?.identityType) {
      if (!roleContext.commerceProfileId) {
        throw new ConflictException({
          code: 'ACTOR_IDENTITY_UNRESOLVED',
          message: 'Your active identity has no single public profile to post as yet.',
        });
      }
      if (requestedProfileId && requestedProfileId !== roleContext.commerceProfileId) {
        throw new ForbiddenException({
          code: 'ACTOR_IDENTITY_MISMATCH',
          message: 'You are not authorized to post as this profile in the active context.',
        });
      }
      requestedProfileId = roleContext.commerceProfileId;
    }
    let commerceProfileId: number | null = null;
    if (requestedProfileId) {
      const isCommerceIntent =
        intent === MomentIntent.OFFER || intent === MomentIntent.SELL_AVAILABLE;
      const authorized = await this.profileScope.isAuthorizedFor(
        sellerId,
        requestedProfileId,
        isCommerceIntent ? 'canManageProducts' : undefined,
      );
      if (!authorized) {
        throw new ForbiddenException(
          isCommerceIntent
            ? 'You do not manage this commerce profile'
            : 'You are not authorized to post as this profile',
        );
      }
      commerceProfileId = requestedProfileId;
    }

    const item = await this.feedRepo.save(
      this.feedRepo.create({
        intent,
        actionType: (dto.actionType as any) || null,
        urgencyLevel: (dto.urgencyLevel as any) || null,
        availabilityStatus: dto.availabilityStatus || null,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        locationRegion: dto.locationRegion || null,
        locationDistrict: dto.locationDistrict || null,
        locationWard: dto.locationWard || null,
        locationLabel: dto.locationLabel || null,
        visibility: (dto.visibility as any) || undefined,
        status: MomentStatus.PUBLISHED,
        businessId: sellerId,
        commerceProfileId,
        type: dto.type as any,
        title: dto.title,
        body: dto.body || null,
        // Phase D: several photos; imageUrl keeps the first for older app versions.
        media: cleanMedia(dto.media),
        topic: dto.topic || null,
        autoListing: dto.autoListing === true,
        communityId: dto.communityId || null,
        imageUrl: cleanMedia(dto.media)?.[0]?.url || dto.imageUrl || null,
        linkedEntityType: dto.linkedEntityType || null,
        linkedEntityId: dto.linkedEntityId || null,
        inlineReferences: await this.resolveInlineReferences((dto.body || dto.title || '').trim())
          .catch((error) => { this.logger?.warn?.('Inline recognition skipped: ' + error); return []; })
          .then((refs: Record<string, any>[]) => {
            if (!dto.linkedEntityType || !dto.linkedEntityId) return refs;
            return refs.filter((r) => {
              const sameType = r.entityType === dto.linkedEntityType
                || (r.entityType === 'listing' && dto.linkedEntityType === 'classified');
              return !(sameType && Number(r.entityId) === Number(dto.linkedEntityId));
            });
          }),
        ctaLabel: dto.ctaLabel || null,
        category: dto.category || null,
        price: dto.price || null,
        // Default freshness window when the caller doesn't set one — Moments
        // represent "what's happening now," not a permanent listing.
        expiresAt: dto.expiresAt
          ? new Date(dto.expiresAt)
          : new Date(Date.now() + 45 * 24 * 60 * 60 * 1000),
        isActive: true,
        cvsScore: 0,
      }),
    );

    // Smart Post: only when the flag is on, and written separately, so the publish itself never depends on the column.
    if (topicSuggestionsEnabled()) {
      const suggestions = await this.resolveTopicSuggestions(dto.topic, dto.title);
      if (suggestions) {
        await this.feedRepo.createQueryBuilder().update(BusinessFeedItem)
          .set({ topicSuggestions: suggestions as any }).where('id = :id', { id: item.id }).execute()
          .catch((error) => this.logger.warn('Topic suggestions not saved: ' + error));
      }
    }
    if (beforeAnnounce) await beforeAnnounce(item);
    this.notifyExplicitMentions(item, item.inlineReferences || []);

    // Moments are first-class discovery documents. Index the human text so
    // Kentexa AI/semantic search can retrieve what people and businesses are
    // saying now, not only permanent listings and profiles.
    // Only public posts become search documents (phase A: followers-only stays out of search).
    if (!item.visibility || item.visibility === MomentVisibility.PUBLIC) this.searchIndex.upsert(
      'moment',
      item.id,
      [item.title, item.body, item.category, item.locationLabel, item.intent].filter(Boolean).join(' \n '),
    ).catch(() => {});

    // Hashtags: save the tags this post uses (never blocks publishing).
    this.hashtags?.sync('moment', item.id, momentTagText(item)).catch(() => {});

    // Notify followers — fire-and-forget
    this.notifyFollowers(sellerId, item).catch((err) =>
      this.logger.warn('Feed notify failed:' + err),
    );

    // Layer 1 of CLAUDE.md's intelligence architecture — record the raw
    // fact, nothing else. record() itself never throws.
    this.activityEvents.record({
      eventType: 'MOMENT_CREATED',
      category: ActivityCategory.CONTENT,
      actorId: sellerId,
      actorProfileId: commerceProfileId,
      actorProfileType: null,
      businessId: sellerId,
      targetType: 'moment',
      targetId: item.id,
      metadata: { type: item.type, intent, urgencyLevel: item.urgencyLevel },
    });

    // NEED-matching — the one genuinely new piece of business logic here,
    // deliberately isolated in its own method behind its own try/catch so
    // it can be disabled or reworked without touching publish() itself.
    // Smart Post step 1 (owner 2026-11-09): only a public Natafuta post alerts sellers. A
    // followers-only need is never shown to strangers (spec section 6).
    if (intent === MomentIntent.NEED && isPublicPost(item)) {
      this.matchNeedToSellers(item).catch((err) =>
        this.logger.warn('NEED-match failed:' + err),
      );
    }

    // Owner approved 2026-12-13: members of the community get the new post in their daily email.
    // Capped at 500 per post; the author is not emailed about their own post.
    if (item.communityId) {
      const postUrl = `${process.env.FRONTEND_URL || 'https://kentexa.com'}/post/${item.id}`;
      await this.feedRepo.manager.query(
        `INSERT INTO public.notification_email_queue ("userId", title, body, "actionUrl")
         SELECT u.id, $2, $3, $4 FROM public.community_member m JOIN public."user" u ON u.id = m."userId"
          WHERE m."communityId" = $1 AND m.status = 'active' AND m."userId" <> $5
            AND u.email IS NOT NULL AND u."emailVerifiedAt" IS NOT NULL AND u."emailDigestOff" = false
          ORDER BY m."createdAt" DESC LIMIT 500`,
        [item.communityId, `Chapisho jipya kwenye jumuiya: ${String(item.title || '').slice(0, 150)}`, String(item.body || '').slice(0, 200), postUrl, sellerId],
      ).catch((err) => this.logger.warn('Community email queue skipped: ' + err));
    }

    return item;
  }

  /** Smart Post: one composer step (already checked by composerEvent()). Never throws. */
  recordComposerStep(userId: number, ev: ComposerEvent): void {
    // record() never throws (activity-event.service.ts); not awaited, so the composer never waits.
    void this.activityEvents.record({
      eventType: ev.eventType,
      category: ActivityCategory.CONTENT,
      actorId: userId,
      actorType: 'user',
      targetType: 'composer',
      metadata: ev.metadata,
    });
  }

  // ── NEED-matching (Moment spec Stage 6) ─────────────────────────────────
  // Proactively tells sellers whose CommerceProfile.category matches a fresh
  // NEED/LOOKING_FOR post that a customer wants what they offer — today a
  // NEED post only converts if a seller happens to scroll past it. Matching
  // is deliberately simple (exact category equality, case-insensitive) —
  // this is a first pass, not the AI-keyword-aware matching CLAUDE.md
  // describes as the eventual goal; it can be swapped for that without
  // touching anything that calls this method. Rate-limited per RECIPIENT
  // (not per NEED post) so a category with many open NEEDs can't flood one
  // seller's notifications.
  private async matchNeedToSellers(item: BusinessFeedItem): Promise<void> {
    if (!item.category || !isPublicPost(item)) return;

    const MAX_MATCHES = 10;
    const RATE_LIMIT_PER_DAY = 5;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const candidates = await this.commerceProfileRepo
      .createQueryBuilder('p')
      .where('LOWER(p.category) = LOWER(:category)', { category: item.category })
      .andWhere('p.ownerId != :posterId', { posterId: item.businessId })
      .orderBy('p.reputationScore', 'DESC')
      .addOrderBy('p.rating', 'DESC')
      .take(MAX_MATCHES)
      .getMany();

    for (const profile of candidates) {
      const recentMatches = await this.activityEvents.countSince(
        profile.ownerId,
        'MOMENT_NEED_MATCHED',
        since,
      );
      if (recentMatches >= RATE_LIMIT_PER_DAY) continue;

      this.notifService
        .notify({
          userId: profile.ownerId,
          type: 'need_match',
          title: 'Mteja anatafuta unachouza',
          body: `"${item.title}" inalingana na aina yako: ${item.category}`,
          actionPage: 'CommerceProfile',
          actionParam: `${item.businessId}-feed-${item.id}`,
          actionCommerceProfileId: profile.id,
        })
        .catch(() => {});

      // businessId carries the RECIPIENT here (not the poster, unlike
      // MOMENT_CREATED) — this is the fact "profile.ownerId was matched
      // to a NEED," which is what the rate-limit check above and any
      // future "NEEDs matched to you" intelligence report needs to query.
      this.activityEvents.record({
        eventType: 'MOMENT_NEED_MATCHED',
        category: ActivityCategory.CONTENT,
        businessId: profile.ownerId,
        relatedBusinessId: item.businessId,
        targetType: 'moment',
        targetId: item.id,
        metadata: { commerceProfileId: profile.id, category: item.category },
      });
    }
  }

  // ── Record engagement + update CVS ───────────────────────────────────────
  async recordEngagement(
    userId: number,
    postId: number,
    type: EngagementType,
  ): Promise<{
    toggled: boolean;
    cvsScore: number;
  }> {
    const existing = await this.engageRepo.findOne({
      where: { userId, postId, type },
    });

    const post = await this.feedRepo.findOne({ where: { id: postId } });
    if (!post) return { toggled: false, cvsScore: 0 };

    const weight = CVS_WEIGHTS[type];
    let toggled = false;

    if (
      existing &&
      (type === EngagementType.SAVE || type === EngagementType.SHARE)
    ) {
      // Toggle off saves and shares
      await this.engageRepo.remove(existing);
      post.cvsScore = Math.max(0, Number(post.cvsScore) - weight);
      if (type === EngagementType.SAVE)
        post.saveCount = Math.max(0, post.saveCount - 1);
      if (type === EngagementType.SHARE)
        post.shareCount = Math.max(0, post.shareCount - 1);
      toggled = false;
    } else if (!existing) {
      await this.engageRepo.save(
        this.engageRepo.create({ userId, postId, type }),
      );
      post.cvsScore = Number(post.cvsScore) + weight;
      if (type === EngagementType.SAVE) post.saveCount++;
      if (type === EngagementType.COMMENT) post.commentCount++;
      if (type === EngagementType.SHARE) post.shareCount++;
      if (type === EngagementType.PURCHASE) post.purchaseCount++;
      if (type === EngagementType.SHIPMENT) post.shipmentCount++;
      toggled = true;
    }

    await this.feedRepo.save(post);

    // Notify on a genuine new save only, never on un-save/toggle-off, and
    // never to yourself. The virtual-entity save path (EngagementsController,
    // for products/classifieds/services) already notified on save — real
    // feed posts (Moments) never got the same treatment, so saving someone
    // else's Moment silently did nothing they'd ever see.
    if (toggled && type === EngagementType.SAVE && post.businessId !== userId) {
      const saver = await this.userRepo.findOne({ where: { id: userId } });
      this.notifService
        .notify({
          userId: post.businessId,
          type: 'save' as any,
          title: '🔖 Moment saved',
          body: `${saver?.name || saver?.storeName || 'Someone'} saved your moment`,
          icon: '❤️',
          actionPage: 'CommerceProfile',
          actionParam: `${post.businessId}-feed-${postId}`,
          actionCommerceProfileId: (post as any).commerceProfileId || undefined,
        })
        .catch(() => {});
    }

    return { toggled, cvsScore: Number(post.cvsScore) };
  }

  // ── Get user's saved posts ────────────────────────────────────────────────
  async getMySaves(userId: number): Promise<BusinessFeedItem[]> {
    const saves = await this.engageRepo.find({
      where: { userId, type: EngagementType.SAVE },
      order: { createdAt: 'DESC' },
      take: 50,
    });
    const postIds = saves.map((s) => s.postId);
    if (!postIds.length) return [];
    return this.feedRepo
      .createQueryBuilder('f')
      .leftJoinAndSelect('f.business', 'b')
      .where('f.id IN (:...ids)', { ids: postIds })
      .getMany();
  }

  // ── Story ring — who has a fresh Moment (last 48h), one per seller ────────
  async getMomentStories(viewerId?: number): Promise<any[]> {
    const since = new Date(Date.now() - 48 * 60 * 60 * 1000);

    const moments = await this.feedRepo
      .createQueryBuilder('f')
      .leftJoinAndSelect('f.business', 'b')
      .where('f.type IN (:...types)', { types: ['moment', 'looking_for'] })
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 }) // followers-only posts: author and followers only
      .andWhere(NOT_MUTED_BY_VIEWER('f')) // phase F: identities this viewer muted
      .andWhere('f."autoListing" = false') // Social Home: no self-posted listings in the Moments row
      .andWhere('f.isActive = true')
      .andWhere('f.createdAt > :since', { since })
      .orderBy('f.createdAt', 'DESC')
      .getMany();

    // One story per PROFILE, not per user — Kened's Personal and Bishoo
    // Intelligence Systems' Business profile posting within the same 48h
    // window are two different identities and each deserves its own story
    // ring slot; keying on raw businessId silently dropped whichever
    // posted less recently.
    const seen = new Set<string>();
    const unique = moments.filter((m) => {
      const key = `${m.businessId}:${(m as any).commerceProfileId || 0}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    let followedIds = new Set<number>();
    if (viewerId) {
      const ids = await this.commerceProfiles
        .getFollowedSellerIds(viewerId)
        .catch(() => []);
      followedIds = new Set(ids);
    }

    // Same fix as CvsService.getFilteredFeed: a story ring circle must show
    // WHICH profile the moment was actually posted as, not always the
    // owner's personal identity — this is the story ring specifically, the
    // most visible surface for a freshly-posted Moment.
    const profileIds = [
      ...new Set(
        unique
          .map((m) => (m as any).commerceProfileId)
          .filter((id): id is number => !!id),
      ),
    ];
    const profiles = profileIds.length
      ? await this.commerceProfileRepo.find({ where: { id: In(profileIds) } })
      : [];
    const profileMap = new Map(profiles.map((p) => [p.id, p]));

    return unique.map((m) => {
      const profile = (m as any).commerceProfileId
        ? profileMap.get((m as any).commerceProfileId)
        : null;
      return {
        momentId: m.id,
        postType: m.type, // 'moment' | 'looking_for'
        intent: (m as any).intent || deriveIntent(m.type),
        imageUrl: stripLegacyPriceOverlay(m.imageUrl),
        caption: m.body,
        category: m.category,
        createdAt: m.createdAt,
        linkedEntityType: m.linkedEntityType,
        linkedEntityId: m.linkedEntityId,
        business: {
          id: m.business?.id,
          name: m.business?.name,
          storeName: m.business?.storeName,
          logo: m.business?.logo,
          businessLocation: (m.business as any)?.businessLocation,
          isFollowing: m.business ? followedIds.has(m.business.id) : false,
          // I2B: canonical actor -- exact stamped profile only; unresolved
          // rows are explicitly flagged, never guessed from the owner.
          ...momentActorFields(profile, m.business?.logo ?? null, (m.business as any)?.isOfficialStore),
        },
      };
    });
  }

  // ── Comments ──────────────────────────────────────────────────────────────
  async addComment(
    userId: number,
    postId: number,
    body: string,
    parentId?: number,
  ): Promise<PostComment> {
    const comment = await this.commentRepo.save(
      this.commentRepo.create({
        postId,
        authorId: userId,
        body: body.trim(),
        parentId: parentId || null,
      }),
    );

    // Award CVS for comment engagement
    await this.recordEngagement(userId, postId, EngagementType.COMMENT);

    // Notify post author
    const post = await this.feedRepo.findOne({ where: { id: postId } });
    if (post && post.businessId !== userId) {
      const commenter = await this.userRepo.findOne({ where: { id: userId } });
      // actionParam carries "{businessId}-feed-{postId}" so Activity.js/App.js/
      // CommerceProfile.js land the tap on the Posts/Feed tab and scroll to/
      // highlight this exact post, instead of the default Products tab.
      // See CommerceProfile.js's pageParam parsing.
      this.notifService
        .notify({
          userId: post.businessId,
          type: 'comment' as any,
          title: `💬 New question on your listing`,
          body: `${commenter?.name || 'A user'}: "${body.slice(0, 60)}${body.length > 60 ? '...' : ''}"`,
          actionPage: 'CommerceProfile',
          actionParam: `${post.businessId}-feed-${postId}`,
          // Without this, a comment on a post published under a BUSINESS
          // profile still landed the owner on their PERSONAL profile when
          // they tapped the notification — CommerceProfile.js's resolver
          // only lands on the right identity when this is set explicitly.
          actionCommerceProfileId: (post as any).commerceProfileId || undefined,
          icon: '💬',
        })
        .catch(() => {});
    }

    return comment;
  }

  async getComments(postId: number): Promise<PostComment[]> {
    return this.commentRepo.find({
      where: { postId, isDeleted: false, parentId: IsNull() },
      relations: { author: true },
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  async getReplies(commentId: number): Promise<PostComment[]> {
    return this.commentRepo.find({
      where: { parentId: commentId, isDeleted: false },
      relations: { author: true },
      order: { createdAt: 'ASC' },
    });
  }

  async deleteComment(userId: number, commentId: number): Promise<void> {
    await this.commentRepo.update(
      { id: commentId, authorId: userId },
      { isDeleted: true },
    );
  }

  // ── Main feed — filtered ──────────────────────────────────────────────────
  async getFeed(
    userId: number | null,
    filter: FeedFilter = 'for_you',
    page = 1,
  ): Promise<{
    items: any[];
    total: number;
  }> {
    const limit = 15;
    const offset = (page - 1) * limit;
    const cutoff48h = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const cutoff7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    switch (filter) {
      case 'trending': {
        // Posts ranked by CVS in last 7 days
        const posts = await this.feedRepo
          .createQueryBuilder('f')
          .leftJoinAndSelect('f.business', 'b')
          .where('f.isActive = true')
          .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
          .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
          .andWhere('f.createdAt > :cutoff', { cutoff: cutoff7d })
          .andWhere('(f.expiresAt IS NULL OR f.expiresAt > NOW())')
          .orderBy('f.cvsScore', 'DESC')
          .addOrderBy('f.purchaseCount', 'DESC')
          .skip(offset)
          .take(limit)
          .getMany();
        return {
          items: await this.formatPosts(posts, 'trending'),
          total: posts.length,
        };
      }

      case 'following': {
        if (!userId) return { items: [], total: 0 };
        const { businessScopedIds, profileScopedIds } = await this.commerceProfiles
          .getFollowedProfiles(userId)
          .catch(() => ({ businessScopedIds: [], profileScopedIds: [] }));
        if (businessScopedIds.length === 0 && profileScopedIds.length === 0) {
          return { items: [], total: 0 };
        }
        const qb = this.feedRepo
          .createQueryBuilder('f')
          .leftJoinAndSelect('f.business', 'b')
          .where('f.isActive = true')
          .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
          .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
          .andWhere('(f.expiresAt IS NULL OR f.expiresAt > NOW())');
        // Following someone's Business profile (or a legacy account-level
        // follow) surfaces everything under that businessId; following any
        // OTHER specific profile (e.g. Personal) surfaces only that exact
        // profile's posts — never the same account's other profiles.
        qb.andWhere(
          new Brackets((sub) => {
            if (businessScopedIds.length > 0) {
              sub.orWhere('f."businessId" IN (:...businessIds)', {
                businessIds: businessScopedIds,
              });
            }
            if (profileScopedIds.length > 0) {
              sub.orWhere('f."commerceProfileId" IN (:...profileIds)', {
                profileIds: profileScopedIds,
              });
            }
          }),
        );
        const posts = await qb
          .orderBy('f.createdAt', 'DESC')
          .skip(offset)
          .take(limit)
          .getMany();
        return {
          items: await this.formatPosts(posts, 'following'),
          total: posts.length,
        };
      }

      case 'nearby': {
        let city = 'Dar es Salaam';
        if (userId) {
          const u = await this.userRepo.findOne({ where: { id: userId } });
          city =
            (u as any)?.city ||
            u?.businessLocation?.split(',')[0]?.trim() ||
            city;
        }
        const listings = await this.classifiedRepo
          .createQueryBuilder('c')
          .leftJoinAndSelect('c.seller', 's')
          .where("c.status = 'active'")
          .andWhere('LOWER(c.location) LIKE LOWER(:city)', {
            city: `%${city.split(' ')[0]}%`,
          })
          .andWhere('c.createdAt > :cutoff', { cutoff: cutoff48h })
          .orderBy('s.reputationScore', 'DESC')
          .addOrderBy('c.createdAt', 'DESC')
          .skip(offset)
          .take(limit)
          .getMany();
        return {
          items: this.formatClassifieds(listings),
          total: listings.length,
        };
      }

      case 'products': {
        const listings = await this.classifiedRepo
          .createQueryBuilder('c')
          .leftJoinAndSelect('c.seller', 's')
          .where("c.status = 'active'")
          .orderBy('s.reputationScore', 'DESC')
          .addOrderBy('c.createdAt', 'DESC')
          .skip(offset)
          .take(limit)
          .getMany();
        return {
          items: this.formatClassifieds(listings),
          total: listings.length,
        };
      }

      case 'services': {
        const services = await this.serviceAdRepo
          .createQueryBuilder('s')
          .leftJoinAndSelect('s.provider', 'u')
          .where("s.status = 'active'").andWhere(PUBLIC_SERVICE_AD('s'))
          .orderBy('s.rating', 'DESC')
          .addOrderBy('s.createdAt', 'DESC')
          .skip(offset)
          .take(limit)
          .getMany();
        return { items: this.formatServices(services), total: services.length };
      }

      case 'businesses': {
        const businesses = await this.userRepo
          .createQueryBuilder('u')
          .where("u.role = 'seller'")
          .andWhere('u."storeName" IS NOT NULL')
          .orderBy('u.reputationScore', 'DESC')
          .addOrderBy('u.followersCount', 'DESC')
          .skip(offset)
          .take(limit)
          .getMany();
        return {
          items: this.formatBusinesses(businesses),
          total: businesses.length,
        };
      }

      case 'for_you':
      default: {
        // Mix: followed posts + nearby + trending + recent
        const forYouFollowed = userId
          ? await this.commerceProfiles
              .getFollowedProfiles(userId)
              .catch(() => ({ businessScopedIds: [], profileScopedIds: [] }))
          : { businessScopedIds: [], profileScopedIds: [] };
        const hasFollows =
          forYouFollowed.businessScopedIds.length > 0 ||
          forYouFollowed.profileScopedIds.length > 0;
        const [followed, trending, recent] = await Promise.all([
          hasFollows
            ? this.feedRepo
                .createQueryBuilder('f')
                .leftJoinAndSelect('f.business', 'b')
                .where('f.isActive = true')
                .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
                .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
                .andWhere(
                  new Brackets((sub) => {
                    if (forYouFollowed.businessScopedIds.length > 0) {
                      sub.orWhere('f."businessId" IN (:...businessIds)', {
                        businessIds: forYouFollowed.businessScopedIds,
                      });
                    }
                    if (forYouFollowed.profileScopedIds.length > 0) {
                      sub.orWhere('f."commerceProfileId" IN (:...profileIds)', {
                        profileIds: forYouFollowed.profileScopedIds,
                      });
                    }
                  }),
                )
                .orderBy('f.createdAt', 'DESC')
                .take(6)
                .getMany()
            : Promise.resolve([]),
          this.feedRepo
            .createQueryBuilder('f')
            .leftJoinAndSelect('f.business', 'b')
            .where('f.isActive = true')
            .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
            .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
            .andWhere('f.createdAt > :cutoff', { cutoff: cutoff7d })
            .orderBy('f.cvsScore', 'DESC')
            .take(5)
            .getMany(),
          this.classifiedRepo
            .createQueryBuilder('c')
            .leftJoinAndSelect('c.seller', 's')
            .where("c.status = 'active'")
            .andWhere('c.createdAt > :cutoff', { cutoff: cutoff48h })
            .orderBy('s.reputationScore', 'DESC')
            .take(6)
            .getMany(),
        ]);

        const [followedFormatted, trendingFormatted] = await Promise.all([
          this.formatPosts(followed, 'following'),
          this.formatPosts(trending, 'trending'),
        ]);
        const items = [
          ...followedFormatted,
          ...trendingFormatted,
          ...this.formatClassifieds(recent),
        ];

        // Deduplicate by id
        const seen = new Set<string>();
        const unique = items.filter((i) => {
          if (seen.has(i.id)) return false;
          seen.add(i.id);
          return true;
        });

        return {
          items: unique.slice(offset, offset + limit),
          total: unique.length,
        };
      }
    }
  }

  // ── Rail item shapers ──────────────────────────────────────────────────────
  // Flat {id, entityId, title, imageUrl, price, category} shape — what
  // DiscoveryRail's card and TrendingCard actually read. The previous
  // getTrending() sourced topProducts/topServices from BusinessFeedItem
  // posts wrapped as {id, data, business, ...} with no top-level title/
  // imageUrl/price/entityId at all, so both the interleaved rail and the
  // "trending now" bar silently rendered empty/icon-only cards and (via
  // DiscoveryRail's goTo()) linked to `ProductDetail-undefined`. These
  // query the real listing entities directly instead.
  private toRailProduct(p: Product): any {
    return {
      id: 'product-' + p.id,
      entityId: p.id,
      title: (p as any).name,
      imageUrl: (p as any).images?.[0] || null,
      price: (p as any).displayPrice ?? (p as any).basePrice ?? null,
      category: (p as any).category || null,
    };
  }

  private toRailClassified(c: Classified): any {
    return {
      id: 'classified-' + c.id,
      entityId: c.id,
      title: c.title,
      imageUrl: (c as any).images?.[0] || null,
      price: (c as any).flashSalePrice || (c as any).price || null,
      category: (c as any).category || null,
    };
  }

  private toRailService(s: ServiceAd): any {
    const provider = (s as any).provider;
    return {
      id: 'service-' + s.id,
      entityId: s.id,
      title: s.title,
      imageUrl: (s as any).images?.[0] || null,
      price: (s as any).price ?? null,
      category: (s as any).category || null,
      business: provider
        ? { id: provider.id, storeName: provider.storeName || provider.name, isFollowing: false }
        : null,
    };
  }

  // ── Trending summary ──────────────────────────────────────────────────────
  async getTrending(): Promise<{
    topProducts: any[];
    topClassifieds: any[];
    topBusinesses: any[];
    topServices: any[];
    topRoutes: any[];
    fastestGrowing: any[];
  }> {
    const [fastGrowing, topBiz, products, classifieds, topSvc, routes] =
      await Promise.all([
        // Fastest growing (CVS gained most in 6h) — real feed posts, unlike
        // the rail queries below which read the listing entities directly.
        this.feedRepo
          .createQueryBuilder('f')
          .leftJoinAndSelect('f.business', 'b')
          .where('f.isActive = true')
          .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
          .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: 0 }) // followers-only posts: author and followers only
          .andWhere('f.createdAt > :cutoff', {
            cutoff: new Date(Date.now() - 6 * 60 * 60 * 1000),
          })
          .orderBy('f.cvsScore', 'DESC')
          .take(5)
          .getMany(),
        // Trending businesses (most new followers). Was `role = 'seller'
        // AND storeName IS NOT NULL` — broke for any multi-role account
        // (User.role only ever holds one value, so a seller who later
        // becomes e.g. a transport provider drops out) and for anyone who
        // applied through the normal seller flow, who only ever gets
        // businessName on SellerProfile, never User.storeName. Widened to
        // match anyone with an approved SellerProfile too, and the
        // storeName requirement dropped (formatBusinesses/the frontend
        // already fall back to the account name when storeName is null).
        this.userRepo
          .createQueryBuilder('u')
          .where(
            `(u.role = :sellerRole OR EXISTS (SELECT 1 FROM seller_profile sp WHERE sp."userId" = u.id AND sp.status = :approved))`,
            { sellerRole: 'seller', approved: SellerStatus.APPROVED },
          )
          .orderBy('u.followersCount', 'DESC')
          .take(10)
          .getMany(),
        // Recent products
        this.productRepo
          .createQueryBuilder('p')
          .where('p.isAvailable = true')
          .andWhere('p.availableOnline = true')
          .andWhere('p.stock > 0')
          .orderBy('p.createdAt', 'DESC')
          .take(10)
          .getMany(),
        // Recent classifieds
        this.classifiedRepo
          .createQueryBuilder('c')
          .where("c.status = 'active'")
          .orderBy('c.createdAt', 'DESC')
          .take(10)
          .getMany(),
        // Popular services
        this.serviceAdRepo
          .createQueryBuilder('s')
          .leftJoinAndSelect('s.provider', 'u')
          .where("s.status = 'active'").andWhere(PUBLIC_SERVICE_AD('s'))
          .orderBy('s.rating', 'DESC')
          .take(10)
          .getMany(),
        // Verified providers' active routes — ACTIVE is the legacy status
        // for already-onboarded Phase 2 API-integrated providers and is
        // treated as equally good-to-show everywhere else in the codebase
        // (see TransportService's own isVerified check); this query alone
        // only matched VERIFIED, which is why the transport rail was empty.
        this.routeRepo
          .createQueryBuilder('r')
          .leftJoinAndSelect('r.provider', 'p')
          .where('r.isActive = true')
          .andWhere('p.status IN (:...statuses)', {
            statuses: [ProviderStatus.VERIFIED, ProviderStatus.ACTIVE],
          })
          .orderBy('r.createdAt', 'DESC')
          .take(10)
          .getMany(),
      ]);

    const fastestGrowingFormatted = await this.formatPosts(fastGrowing, 'trending');

    // Today's published trip capacity for the shown routes — best-effort;
    // a route with nothing published today just omits the slot count
    // rather than showing a fabricated one.
    const today = new Date().toISOString().slice(0, 10);
    const routeIds = routes.map((r) => r.id);
    const availabilityByRouteId = new Map<number, number>();
    if (routeIds.length) {
      const todaysAvailability = await this.availabilityRepo.find({
        where: { routeId: In(routeIds), date: today },
      });
      for (const a of todaysAvailability) {
        if (a.routeId == null) continue;
        availabilityByRouteId.set(a.routeId, Math.max(0, a.totalSlots - a.usedSlots));
      }
    }

    const topRoutes = routes.map((r) => {
      const routeLabel =
        r.routeType === 'intercity' && r.originCity && r.destinationCity
          ? `${r.originCity} → ${r.destinationCity}`
          : r.routeType === 'local_loop' && r.loopStops?.length
            ? r.loopStops.join(' → ')
            : r.coverageCity || r.coverageWards?.join(', ') || '';
      return {
        id: 'route-' + r.id,
        entityId: r.id,
        routeType: r.routeType,
        routeLabel,
        location: r.originCity || r.coverageCity || null,
        pricePerKg: r.pricePerKg || null,
        fixedFee: r.fixedFee || null,
        maxWeightKg: r.provider?.defaultMaxWeightKg || null,
        slotsAvailable: availabilityByRouteId.get(r.id) ?? null,
        provider: {
          id: r.provider?.userId,
          name: r.provider?.name,
          logoUrl: r.provider?.logoUrl || null,
        },
      };
    });

    return {
      topProducts: products.map((p) => this.toRailProduct(p)),
      topClassifieds: classifieds.map((c) => this.toRailClassified(c)),
      fastestGrowing: fastestGrowingFormatted,
      topBusinesses: this.formatBusinesses(topBiz),
      topServices: topSvc.map((s) => this.toRailService(s)),
      topRoutes,
    };
  }

  // ── Discover feed (for homepage) ─────────────────────────────────────────
  async getDiscoverFeed(userId?: number): Promise<{
    suggestedSellers: any[];
    suggestedServices: any[];
    nearbyListings: any[];
    followedFeed: any[];
    hasFollows: boolean;
  }> {
    const cutoff48h = new Date(Date.now() - 48 * 60 * 60 * 1000);

    const [sellers, services, listings] = await Promise.all([
      // Same widening this session already applied elsewhere: role-only
      // matching breaks for multi-role accounts, and storeName-only
      // matching excludes anyone who applied through the normal seller
      // flow (businessName lives on SellerProfile, not User.storeName).
      this.userRepo
        .createQueryBuilder('u')
        .where(
          `(u.role IN ('seller', 'admin', 'manager') OR EXISTS (SELECT 1 FROM seller_profile sp WHERE sp."userId" = u.id AND sp.status = 'approved'))`,
        )
        .orderBy('u.createdAt', 'DESC')
        .take(12)
        .getMany(),
      this.serviceAdRepo
        .createQueryBuilder('s')
        .leftJoinAndSelect('s.provider', 'u')
        .where("s.status = 'active'").andWhere(PUBLIC_SERVICE_AD('s'))
        .orderBy('s.rating', 'DESC')
        .take(6)
        .getMany(),
      this.classifiedRepo
        .createQueryBuilder('c')
        .leftJoinAndSelect('c.seller', 's')
        .where("c.status = 'active'")
        .andWhere('c.createdAt > :cutoff', { cutoff: cutoff48h })
        .orderBy('s.reputationScore', 'DESC')
        .take(8)
        .getMany(),
    ]);

    let followedFeed: any[] = [];
    let followedSellerIds = new Set<number>();
    let followedProfileIds = new Set<number>();

    if (userId) {
      const { businessScopedIds, profileScopedIds } = await this.commerceProfiles
        .getFollowedProfiles(userId)
        .catch(() => ({ businessScopedIds: [], profileScopedIds: [] }));
      followedSellerIds = new Set(businessScopedIds);
      followedProfileIds = new Set(profileScopedIds);

      if (businessScopedIds.length > 0 || profileScopedIds.length > 0) {
        const qb = this.feedRepo
          .createQueryBuilder('f')
          .leftJoinAndSelect('f.business', 'b')
          .where('f.isActive = true')
          .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
          .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
          .andWhere('(f.expiresAt IS NULL OR f.expiresAt > NOW())');
        qb.andWhere(
          new Brackets((sub) => {
            if (businessScopedIds.length > 0) {
              sub.orWhere('f."businessId" IN (:...businessIds)', {
                businessIds: businessScopedIds,
              });
            }
            if (profileScopedIds.length > 0) {
              sub.orWhere('f."commerceProfileId" IN (:...profileIds)', {
                profileIds: profileScopedIds,
              });
            }
          }),
        );
        const followed = await qb.orderBy('f.createdAt', 'DESC').take(20).getMany();

        followedFeed = await this.formatPosts(followed, 'business_post');
      }
    }

    // Each suggested seller's own BUSINESS commerceProfileId — without
    // this, Story/seller cards on HomeFeed link through the bare account
    // id, which the profile page defaults to resolving as the PERSONAL
    // profile instead of the business actually shown on the card.
    const sellerProfileByOwnerId = await this.commerceProfiles
      .findMapForOwnersByType(
        sellers.map((u) => u.id),
        CommerceProfileType.BUSINESS,
      )
      .catch(() => new Map());

    return {
      suggestedSellers: sellers.map((u) => ({
        id: u.id,
        userId: u.id,
        commerceProfileId: sellerProfileByOwnerId.get(u.id)?.id || null,
        storeName: u.storeName,
        name: u.name,
        logo: u.logo,
        coverImage: u.coverImage,
        businessLocation: u.businessLocation,
        reputationScore: (u as any).reputationScore || 0,
        completedOrders: (u as any).completedOrders || 0,
        rating: u.rating || 0,
        followersCount: u.followersCount || 0,
        isFollowing: sellerProfileByOwnerId.get(u.id)
          ? followedProfileIds.has(sellerProfileByOwnerId.get(u.id)!.id)
          : followedSellerIds.has(u.id),
      })),
      suggestedServices: services,
      nearbyListings: listings,
      followedFeed,
      hasFollows: followedSellerIds.size > 0 || followedProfileIds.size > 0,
    };
  }

  // ── Business feed (for profile page) ─────────────────────────────────────
  // A profile's timeline contains only posts stamped with that profile.
  // Untagged legacy posts have no provable actor and must not appear on
  // every personal/business profile belonging to the same account.
  async getBusinessFeed(
    sellerId: number,
    commerceProfileId?: number,
    viewerId?: number | null,
  ): Promise<BusinessFeedItem[]> {
    // Followers-only posts show on the profile only to its author and followers (phase A).
    const qb = this.feedRepo.createQueryBuilder('f')
      .where('f."businessId" = :sellerId', { sellerId })
      .andWhere('f.isActive = true')
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 });
    if (commerceProfileId) qb.andWhere('f."commerceProfileId" = :commerceProfileId', { commerceProfileId });
    const items = await qb
      // A profile's own Posts tab is a chronological timeline of what THIS
      // identity has shared — like any social app's own-profile grid — not
      // an algorithmically-ranked discovery surface. Sorting by cvsScore
      // first (as HomeFeed's discovery feed correctly does) put an old
      // post with accumulated engagement above a brand-new one with none,
      // which read as "new posts sink to the bottom" from the profile
      // owner's own page.
      .orderBy('f.createdAt', 'DESC')
      .take(20)
      .getMany();
    // Strips the old burned-in price+category banner from any Moment
    // created before that overlay was removed — read-time only, no data
    // migration, see strip-legacy-overlay.util.ts.
    // Owner 2026-11-17: the readers number ("views") is the same as on Home: signed-in readers
    // (viewCount) plus guest browsers. Without it the profile's eye showed no number.
    const guests = this.postViews
      ? await this.postViews.guestCounts(items.map((f) => Number(f.id))).catch(() => new Map<number, number>())
      : new Map<number, number>();
    return items.map((f) => ({
      ...f,
      imageUrl: stripLegacyPriceOverlay(f.imageUrl),
      views: Number((f as any).viewCount || 0) + (guests.get(Number(f.id)) || 0),
    })) as BusinessFeedItem[];
  }

  /**
   * Phase D (owner approved 2026-11-02): the author edits a post within 15 minutes of
   * publishing. Text, photos and audience only; type, links, price and identity stay as
   * published. The MOMENT_CREATED event is never rewritten; the edit records its own event.
   */
  async editPost(
    userId: number,
    postId: number,
    dto: { title?: string; body?: string | null; media?: any[] | null; visibility?: string },
    now: Date = new Date(),
  ): Promise<BusinessFeedItem> {
    const post = await this.feedRepo.findOne({ where: { id: postId, businessId: userId, isActive: true } });
    if (!post) throw new NotFoundException('Chapisho halipatikani.');
    const ageMs = now.getTime() - new Date(post.createdAt).getTime();
    if (ageMs > COMPOSER_LIMITS.editMinutes * 60 * 1000) {
      throw new ForbiddenException(`Chapisho linaweza kuhaririwa ndani ya dakika ${COMPOSER_LIMITS.editMinutes} tu.`);
    }
    // A Makala keeps its own limits when edited.
    const article = (post as any).intent === 'article';
    assertComposerText({ ...dto, intent: (post as any).intent });
    assertMedia(dto.media, article ? ARTICLE_LIMITS.photos : COMPOSER_LIMITS.photos);
    if (dto.visibility !== undefined && ![MomentVisibility.PUBLIC, MomentVisibility.FOLLOWERS].includes(dto.visibility as any)) {
      throw new BadRequestException('Chagua "Wote" au "Wanaofuata".');
    }
    const changes: Partial<BusinessFeedItem> = {};
    if (typeof dto.title === 'string') {
      if (!dto.title.trim()) throw new BadRequestException('Andika kitu kwenye chapisho.');
      changes.title = dto.title;
    }
    if (dto.body !== undefined) {
      changes.body = dto.body || null;
      changes.inlineReferences = await this.resolveInlineReferences((dto.body || dto.title || '').trim())
        .catch((error) => { this.logger?.warn?.('Inline recognition skipped during edit: ' + error); return []; })
        .then((refs: Record<string, any>[]) => {
          if (!post.linkedEntityType || !post.linkedEntityId) return refs;
          return refs.filter((r) => {
            const sameType = r.entityType === post.linkedEntityType
              || (r.entityType === 'listing' && post.linkedEntityType === 'classified');
            return !(sameType && Number(r.entityId) === Number(post.linkedEntityId));
          });
        });
    }
    if (dto.media !== undefined) {
      changes.media = cleanMedia(dto.media);
      changes.imageUrl = changes.media?.[0]?.url || null;
    }
    if (dto.visibility !== undefined) changes.visibility = dto.visibility as MomentVisibility;
    const fields = Object.keys(changes);
    if (!fields.length) return post;
    changes.editedAt = now;
    await this.feedRepo.update(post.id, changes as any);
    const saved = { ...post, ...changes } as BusinessFeedItem;
    if (dto.body !== undefined && Array.isArray(changes.inlineReferences)) {
      const priorMentionOwners = new Set((post.inlineReferences || []).filter((r: any) => r.source === 'mention').map((r: any) => Number(r.navigationOwnerId)));
      const newMentions = changes.inlineReferences.filter((r: any) => r.source === 'mention' && !priorMentionOwners.has(Number(r.navigationOwnerId)));
      this.notifyExplicitMentions(saved, newMentions);
    }

    // Search follows the edit: a post made followers-only leaves search.
    if (!saved.visibility || saved.visibility === MomentVisibility.PUBLIC) {
      this.searchIndex.upsert('moment', saved.id,
        [saved.title, saved.body, saved.category, saved.locationLabel, saved.intent].filter(Boolean).join(' \n ')).catch(() => {});
    } else {
      this.searchIndex.remove('moment', saved.id).catch(() => {});
    }
    // Hashtags follow the edited text.
    if (changes.title !== undefined || changes.body !== undefined) {
      this.hashtags?.sync('moment', saved.id, momentTagText(saved)).catch(() => {});
    }
    this.activityEvents.record({
      eventType: 'MOMENT_EDITED',
      category: ActivityCategory.CONTENT,
      actorId: userId,
      actorProfileId: post.commerceProfileId,
      actorProfileType: null,
      businessId: userId,
      targetType: 'moment',
      targetId: post.id,
      metadata: { fields },
    });
    return saved;
  }

  async deletePost(sellerId: number, postId: number): Promise<void> {
    const result = await this.feedRepo.update(
      { id: postId, businessId: sellerId },
      { isActive: false, status: MomentStatus.ARCHIVED },
    );
    if (result.affected) {
      this.hashtags?.remove('moment', postId).catch(() => {});
      this.activityEvents.record({
        eventType: 'MOMENT_STATUS_CHANGED',
        category: ActivityCategory.CONTENT,
        actorId: sellerId,
        businessId: sellerId,
        targetType: 'moment',
        targetId: postId,
        metadata: { status: MomentStatus.ARCHIVED },
      });
    }
  }

  // ── Format helpers ────────────────────────────────────────────────────────
  // Resolves each post's commerceProfileId to the actual CommerceProfile it
  // was published as, so the card shows and links to THAT identity (e.g. a
  // business profile) instead of the owning account's raw User record,
  // which is always what f.business resolves to and always what a bare
  // account-id link falls back to. Same fix already applied in CvsService's
  // main feed path and the story-ring moments query — this was the one
  // remaining spot (trending/following tabs, discover's followedFeed) still
  // returning the unresolved account, which is why a post published as a
  // business profile still opened the owner's personal profile on click.
  private async formatPosts(posts: BusinessFeedItem[], feedType: string) {
    const profileIds = [
      ...new Set(
        posts
          .map((f) => f.commerceProfileId)
          .filter((id): id is number => !!id),
      ),
    ];
    const profiles = profileIds.length
      ? await this.commerceProfileRepo.find({ where: { id: In(profileIds) } })
      : [];
    const profileMap = new Map(profiles.map((p) => [p.id, p]));

    return posts.map((f) => {
      const rawBiz = (f as any).business;
      const profile = f.commerceProfileId
        ? profileMap.get(f.commerceProfileId)
        : null;
      const business = rawBiz
        ? {
            ...rawBiz,
            ...momentActorFields(profile, rawBiz.logo, rawBiz.isOfficialStore),
          }
        : rawBiz;
      return {
        id: 'feed-' + f.id,
        feedType,
        createdAt: f.createdAt,
        // Old rows predate `intent`/`status` (both nullable/defaulted at the
        // column level, but a pre-migration row still resolved with `intent:
        // null` until now) — derive rather than backfill so every post the
        // frontend ever sees carries a usable intent without a data migration.
        data: {
          ...f,
          intent: f.intent || deriveIntent(f.type),
          status: f.status || MomentStatus.PUBLISHED,
          imageUrl: stripLegacyPriceOverlay(f.imageUrl),
        },
        business,
        cvsScore: f.cvsScore,
        saveCount: f.saveCount,
        commentCount: f.commentCount,
        purchaseCount: f.purchaseCount,
      };
    });
  }

  private formatClassifieds(items: any[]) {
    return items.map((c) => ({
      id: 'classified-' + c.id,
      feedType: 'product',
      createdAt: c.createdAt,
      data: c,
      business: c.seller,
    }));
  }

  private formatServices(items: any[]) {
    return items.map((s) => ({
      id: 'service-' + s.id,
      feedType: 'service',
      createdAt: s.createdAt,
      data: s,
      business: s.provider,
    }));
  }

  private formatBusinesses(items: any[]) {
    return items.map((u) => ({
      id: 'biz-' + u.id,
      feedType: 'business',
      createdAt: u.createdAt,
      data: u,
      business: u,
    }));
  }

  // ── Notify followers ──────────────────────────────────────────────────────
  private async notifyFollowers(
    sellerId: number,
    item: BusinessFeedItem,
  ): Promise<void> {
    // The post's own commerceProfileId (which identity it was actually
    // published as) wins over the account's raw User fields — otherwise a
    // moment shared while the PERSONAL profile was active still announces
    // itself under the account's business storeName. actionCommerceProfileId
    // below already correctly used item.commerceProfileId; this was the one
    // place still pulling the display name from a completely different,
    // profile-agnostic source.
    const itemCommerceProfileId = (item as any).commerceProfileId as
      | number
      | null
      | undefined;
    const commerceProfile = itemCommerceProfileId
      ? await this.commerceProfileRepo
          .findOne({ where: { id: itemCommerceProfileId } })
          .catch(() => null)
      : null;
    const business = await this.userRepo.findOne({ where: { id: sellerId } });
    const bizName =
      commerceProfile?.displayName ||
      business?.storeName ||
      business?.name ||
      'Biashara';
    // Profile-scoped followers of this exact profile always get notified;
    // legacy account-level followers only when this post was published
    // under the account's own BUSINESS profile (see
    // CommerceProfilesService.getPostNotificationAudience for why) — this
    // is what stops a personal-profile moment from blasting every legacy
    // business-follower, and starts profile-scoped followers receiving
    // anything at all.
    const followerIds = await this.commerceProfiles
      .getPostNotificationAudience(sellerId, itemCommerceProfileId)
      .catch(() => []);
    for (const followerId of followerIds) {
      this.notifService
        .businessFeedPost(
          followerId,
          bizName,
          item.title,
          sellerId,
          (item as any).commerceProfileId,
          item.id,
        )
        .catch(() => {});
    }
  }
}
