import { Injectable, ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { identityVerified } from './moment-actor';
import {
  CommerceProfile,
  CommerceProfileType,
  CommerceProfileStatus,
} from './entities/commerce-profile.entity';
import { CommerceProfileFollow } from './entities/commerce-profile-follow.entity';
import { CommerceProfileMember } from './entities/commerce-profile-member.entity';
import { User } from '../users/entities/user.entity';
import { Review } from '../store/review.entity';
import { Follow } from '../store/follow.entity';
import { ProductReview } from '../products/entities/product-review.entity';
import { SearchIndexService } from '../search/search-index.service';
import { normalizeSearchQuery } from '../search/search-term-normalizer.util';
import { buildMultiTermLikeClause } from '../search/search-query.util';
import { AiSellerEnrichmentService } from '../ai/ai-seller-enrichment.service';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';

const RESERVED_USERNAMES = new Set([
  'admin',
  'api',
  'app',
  'help',
  'support',
  'kentexa',
  'about',
  'contact',
  'login',
  'register',
  'settings',
  'null',
  'undefined',
]);

@Injectable()
export class CommerceProfilesService {
  constructor(
    @InjectRepository(CommerceProfile)
    private repo: Repository<CommerceProfile>,
    @InjectRepository(CommerceProfileFollow)
    private followRepo: Repository<CommerceProfileFollow>,
    @InjectRepository(CommerceProfileMember)
    private memberRepo: Repository<CommerceProfileMember>,
    @InjectRepository(User)
    private userRepo: Repository<User>,
    @InjectRepository(Review)
    private reviewRepo: Repository<Review>,
    @InjectRepository(ProductReview)
    private productReviewRepo: Repository<ProductReview>,
    @InjectRepository(Follow)
    private legacyFollowRepo: Repository<Follow>,
    private readonly searchIndex: SearchIndexService,
    private readonly aiEnrichment: AiSellerEnrichmentService,
    private readonly notifService: InAppNotificationService,
    private readonly activityEvents: ActivityEventService,
  ) {}

  // Shared by createProfile()/updatePublicFields() — runs the AI enrichment
  // task, stores the result on the profile, and folds its keywords into the
  // same text that gets embedded, so semantic search benefits too. Entirely
  // non-fatal: an enrichment failure never blocks the profile save it's
  // triggered from (same convention as the embedding upsert beside it).
  private async enrichAndIndex(profile: CommerceProfile): Promise<void> {
    try {
      const enrichment = await this.aiEnrichment.enrich({
        displayName: profile.displayName,
        bio: profile.bio,
        category: profile.category,
        imageUrl: profile.photoUrl || undefined,
      });
      const aiKeywords = enrichment ? JSON.stringify(enrichment) : null;
      if (aiKeywords) await this.repo.update(profile.id, { aiKeywords });

      const embedText = [
        profile.displayName,
        profile.bio,
        profile.category,
        profile.location,
        enrichment?.keywords?.join(' '),
        enrichment?.useCases?.join(' '),
      ]
        .filter(Boolean)
        .join(' \n ');
      await this.searchIndex.upsert('profile', profile.id, embedText);
    } catch {
      /* non-fatal — the profile save already succeeded */
    }
  }

  // Slugifies `seed` and appends a numeric suffix until it's free. Never
  // throws on collision — always returns something usable, since this
  // runs both at interactive signup time and inside the unattended
  // backfill script.
  async generateUniqueUsername(seed: string): Promise<string> {
    const base =
      seed
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 24) || 'user';

    let candidate = base;
    let suffix = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (
        !RESERVED_USERNAMES.has(candidate) &&
        !(await this.repo.findOne({ where: { username: candidate } }))
      ) {
        return candidate;
      }
      suffix += 1;
      candidate = `${base}${suffix}`;
    }
  }

  async assignOfficialKentexaHandle(profileId: number): Promise<CommerceProfile> {
    const profile = await this.findById(profileId);
    const existing = await this.repo.findOne({ where: { username: 'kentexa' } });
    if (existing && existing.id !== profileId) {
      throw new ConflictException('@kentexa is already assigned');
    }
    await this.repo.update(profileId, {
      username: 'kentexa',
      displayName: 'Kentexa',
      isVerified: true,
    });
    const updated = await this.findById(profileId);
    this.enrichAndIndex(updated).catch(() => {});
    return updated;
  }

  async getOfficialKentexaProfile(): Promise<CommerceProfile | null> {
    return this.repo.findOne({ where: { username: 'kentexa', status: CommerceProfileStatus.ACTIVE } });
  }

  async findByUsername(username: string): Promise<CommerceProfile | null> {
    return this.repo.findOne({
      where: { username: username.toLowerCase() },
    });
  }

  // Public — backs unified search's People/Businesses results. Same LIKE-
  // match shape as products/classifieds/services search; this is the piece
  // that was missing entirely (only an exact-username lookup existed
  // before), which is why searching a person's or business's name used to
  // return nothing no matter how the query was classified.
  //
  // Also matches category/bio/aiKeywords (not just name) — the fix for
  // "camera shop" / "duka la kamera" finding nothing: a shop-intent query
  // is never going to literally match a business's displayName, but
  // AiSellerEnrichmentService already writes exactly this kind of term
  // into aiKeywords on every profile save (enrichAndIndex() above). Reuses
  // the same normalizeSearchQuery + buildMultiTermLikeClause pipeline
  // products/classifieds search already use, so "kamera"/"camera" synonym
  // expansion and shop/duka/seller stopword-stripping (see
  // search-term-normalizer.util.ts) apply here too.

  // A suggested profile must already be doing something on KenteXa (owner 2026-12-06): a
  // public post, or a live product, classified or service, each published AS that profile.
  private static readonly HAS_ACTIVITY_SQL = `(
    EXISTS (SELECT 1 FROM business_feed_item bfi WHERE bfi."commerceProfileId" = p.id AND bfi.status = 'published' AND bfi.visibility = 'public')
    OR EXISTS (SELECT 1 FROM product pr WHERE pr."commerceProfileId" = p.id AND pr."isActive" = true)
    OR EXISTS (SELECT 1 FROM classified cl WHERE cl."commerceProfileId" = p.id AND cl.status = 'active')
    OR EXISTS (SELECT 1 FROM service_ad sa WHERE sa."commerceProfileId" = p.id AND sa.status = 'active')
  )`;
  // A contributor: a public, published post made as that profile (owner 2026-12-07: they lead Wafuate).
  private static readonly HAS_PUBLIC_POST_SQL =
    `EXISTS (SELECT 1 FROM business_feed_item bfi WHERE bfi."commerceProfileId" = p.id AND bfi.status = 'published' AND bfi.visibility = 'public')`;
  // Owner 2026-12-06: BiS is pinned for new users next to the KenteXa profile. Pinned profiles are
  // an explicit choice, so they are shown without the activity check.
  private static readonly PINNED_ONBOARDING_IDS = [2, 26];

  // New-user follow suggestions: the official KenteXa profile, then one active
  // business in the user's city. No business is pinned by its id (owner
  // 2026-10-13: no special cases for any person or business); an admin-chosen
  // "featured profiles" setting comes later with N1.
  async getOnboardingSuggestions(userId: number, city?: string) {
    const official = await this.getOfficialKentexaProfile();
    const pinnedRows = await this.repo.find({ where: { id: In(CommerceProfilesService.PINNED_ONBOARDING_IDS.filter(id => id !== official?.id)) } });
    const pinned = [official, ...pinnedRows].filter(
      (p, i, all): p is CommerceProfile => !!p && p.status === CommerceProfileStatus.ACTIVE && p.ownerId !== userId
        && all.findIndex(x => x?.id === p.id) === i,
    );
    // Never an empty IN () list: -1 matches no profile.
    const excludedIds = pinned.length ? pinned.map(p => p.id) : [-1];
    const location = city?.trim().slice(0, 80);
    let local: CommerceProfile | null = null;
    if (location) {
      // Match a whole city phrase, not a wildcard supplied by the caller.
      // Each regex special character is escaped with one backslash ($& = the
      // character itself); the old replacement text was corrupted and turned
      // such a city into nonsense, so it never matched.
      const escaped = location.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      local = await this.repo.createQueryBuilder('p')
        .where('p.status = :status', { status: CommerceProfileStatus.ACTIVE })
        .andWhere('p.type = :type', { type: CommerceProfileType.BUSINESS })
        .andWhere('p.ownerId != :userId', { userId })
        .andWhere('p.hiddenFromPublic = false')
        .andWhere('p.id NOT IN (:...excludedIds)', { excludedIds })
        .andWhere('LOWER(p.location) ~ :location', { location: `(^|[^a-z])${escaped}([^a-z]|$)` })
        .andWhere(CommerceProfilesService.HAS_ACTIVITY_SQL)
        .orderBy('p.isVerified', 'DESC')
        .addOrderBy('p.followersCount', 'DESC')
        .addOrderBy('p.id', 'ASC')
        .getOne();
    }
    const profiles = [...pinned, ...(local && !pinned.some(p => p.id === local.id) ? [local] : [])];
    return Promise.all(profiles.map(async profile => ({
      id: profile.id, ownerId: profile.ownerId, displayName: profile.displayName,
      username: profile.username, photoUrl: profile.photoUrl, location: profile.location,
      type: profile.type, isVerified: profile.isVerified,
      isOfficialPlatformProfile: profile.id === official?.id,
      isLocalSuggestion: profile.id === local?.id,
      isFollowing: await this.isFollowing(userId, profile.id),
    })));
  }

  /** Gundua's people (owner 2026-12-07): public personal profiles, random each request. */
  async peopleDirectory(limit = 12, interest: { profileIds: number[]; categories: string[] } = { profileIds: [], categories: [] }) {
    const take = Math.min(Math.max(Number(limit) || 12, 1), 30);
    const q = this.repo.createQueryBuilder('p')
      .where('p.type = :type', { type: CommerceProfileType.PERSONAL })
      .andWhere('p.status = :status', { status: CommerceProfileStatus.ACTIVE })
      .andWhere('p.hiddenFromPublic = false')
      .andWhere("COALESCE(TRIM(p.displayName), '') <> ''");
    // Interest first when the viewer has recent views (design 4b); random order after that.
    if (interest.categories.length) {
      q.orderBy('CASE WHEN p.category IN (:...interestCats) THEN 0 ELSE 1 END', 'ASC')
        .setParameter('interestCats', interest.categories)
        .addOrderBy('RANDOM()');
    } else {
      q.orderBy('RANDOM()');
    }
    const rows = await q.limit(take).getMany();
    return rows.map((p) => ({
      id: p.id, ownerId: p.ownerId, displayName: p.displayName, username: p.username, photoUrl: p.photoUrl,
      location: p.location, type: p.type, category: (p as any).category ?? null, isVerified: p.isVerified,
      followersCount: p.followersCount || 0, isContributor: false,
    }));
  }

  /**
   * Home feed "Wafuate" (owner 2026-10-26): businesses, offices, transport, service
   * providers and people to follow - never the viewer's own profiles, never ones the
   * viewer already follows, never hidden or inactive ones. KenteXa's own profile
   * first, then the viewer's town, verified, most followed. Identity first: every
   * kind of profile, not only sellers.
   */
  async getFollowSuggestions(
    userId: number | undefined,
    city?: string,
    limit = 6,
    interest: { profileIds: number[]; categories: string[] } = { profileIds: [], categories: [] },
  ) {
    const take = Math.min(Math.max(Number(limit) || 6, 1), 20);
    const location = (city || '').trim().toLowerCase().slice(0, 80);
    const q = this.repo.createQueryBuilder('p')
      .where('p.status = :status', { status: CommerceProfileStatus.ACTIVE })
      .andWhere('p.hiddenFromPublic = false')
      .andWhere("COALESCE(TRIM(p.displayName), '') <> ''")
      .andWhere(CommerceProfilesService.HAS_ACTIVITY_SQL);
    if (userId) {
      q.andWhere('p.ownerId != :userId', { userId })
        .andWhere('NOT EXISTS (SELECT 1 FROM commerce_profile_follow f WHERE f."commerceProfileId" = p.id AND f."followerId" = :userId)', { userId });
    }
    // Raw ORDER BY expressions with LIMIT (no joins, so no take() subquery needed).
    // Contributors first (owner 2026-12-07): profiles that write public posts lead, so the
    // people who post gain followers. Then the viewer's town, then a random order per request,
    // so each viewer sees a different set of people (owner 2026-12-07: not the same top list).
    // Interest first (design 4b, owner-approved): categories the viewer looked at in 30 days.
    // Empty when personalisation is off, for guests, or with no history.
    if (interest.categories.length) {
      q.orderBy(`CASE WHEN p.category IN (:...interestCats) THEN 0 ELSE 1 END`, 'ASC')
        .addOrderBy(`CASE WHEN ${CommerceProfilesService.HAS_PUBLIC_POST_SQL} THEN 0 ELSE 1 END`, 'ASC')
        .setParameter('interestCats', interest.categories);
    } else {
      q.orderBy(`CASE WHEN ${CommerceProfilesService.HAS_PUBLIC_POST_SQL} THEN 0 ELSE 1 END`, 'ASC');
    }
    if (location) q.addOrderBy(`CASE WHEN POSITION(:loc IN LOWER(COALESCE(p.location, ''))) > 0 THEN 1 ELSE 0 END`, 'DESC');
    q.addOrderBy('RANDOM()')
      .limit(take * 4); // over-fetch, then keep one card per person below
    if (location) q.setParameter('loc', location);
    const ranked = await q.getMany();
    // One card per person (owner 2026-12-07): one account with several profiles shows once,
    // as its highest-ranked profile (a contributor's profile wins over its other profiles).
    const seenOwners = new Set<number>();
    const rows = ranked.filter((p) => {
      if (seenOwners.has(p.ownerId)) return false;
      seenOwners.add(p.ownerId);
      return true;
    }).slice(0, take);
    const contributorIds = new Set<number>();
    if (rows.length) {
      const found = await this.repo.createQueryBuilder('p')
        .select('p.id', 'id')
        .where('p.id IN (:...ids)', { ids: rows.map(r => r.id) })
        .andWhere(CommerceProfilesService.HAS_PUBLIC_POST_SQL)
        .getRawMany();
      for (const r of found) contributorIds.add(Number(r.id));
    }
    // Reason line: named only when true. A card gets a reason when a profile the viewer looked at
    // in the last 30 days has the same category; the name shown is that viewed profile's name.
    const viewedByCategory = new Map<string, string>();
    if (interest.profileIds.length && interest.categories.length && rows.length) {
      const viewed: Array<{ displayName: string; category: string }> = await this.repo.manager.query(
        `SELECT "displayName", category FROM commerce_profile WHERE id = ANY($1::int[]) AND category IS NOT NULL`,
        [interest.profileIds]);
      for (const v of viewed) if (v.displayName && !viewedByCategory.has(v.category)) viewedByCategory.set(v.category, v.displayName);
    }
    return rows.map((p) => {
      const category = (p as any).category ?? null;
      const viewedName = category ? viewedByCategory.get(category) : undefined;
      return {
        id: p.id, ownerId: p.ownerId, displayName: p.displayName, username: p.username, photoUrl: p.photoUrl,
        location: p.location, type: p.type, category, isVerified: p.isVerified,
        followersCount: p.followersCount || 0, isContributor: contributorIds.has(p.id),
        reason: viewedName ? `Kwa sababu umetazama ${viewedName}` : null,
      };
    });
  }

  async search(q: string, limit = 15): Promise<CommerceProfile[]> {
    const query = q?.trim();
    if (!query) return [];
    const { patterns } = normalizeSearchQuery(query);
    const { clause: keywordClause, params: keywordParams } =
      buildMultiTermLikeClause(
        ['LOWER(p.category)', 'LOWER(p.bio)', 'LOWER(p.aiKeywords)'],
        patterns,
        'kw',
      );
    return this.repo
      .createQueryBuilder('p')
      .where('p.status = :status', { status: CommerceProfileStatus.ACTIVE })
      .andWhere('p.hiddenFromPublic = false') // training offices etc. never in search
      .andWhere(
        `((LOWER(p.displayName) LIKE :q OR LOWER(p.username) LIKE :q) OR ${keywordClause})`,
        { q: `%${query.toLowerCase()}%`, ...keywordParams },
      )
      .orderBy('p.isVerified', 'DESC')
      .addOrderBy('p.followersCount', 'DESC')
      .take(limit)
      .getMany();
  }

  /**
   * A profile hidden from the public (training office) or still waiting
   * (PENDING: office or seller not approved yet, owner 2026-10-13) is visible
   * only to its owner, its staff (anyone who can act as it) and admins.
   */
  async canSeeHidden(profile: CommerceProfile, viewer?: { id?: number; role?: string } | null): Promise<boolean> {
    if (!profile.hiddenFromPublic && profile.status !== CommerceProfileStatus.PENDING) return true;
    if (!viewer?.id) return false;
    if (viewer.role === 'admin' || viewer.id === profile.ownerId) return true;
    const mine = await this.findAccessibleForUser(viewer.id).catch(() => [] as any[]);
    return (mine as any[]).some((p) => p?.id === profile.id);
  }

  async findById(id: number): Promise<CommerceProfile> {
    const profile = await this.repo.findOne({ where: { id } });
    if (!profile) throw new NotFoundException('Commerce profile not found');
    return profile;
  }

  // Every profile a user owns — the personal one they got at signup, plus
  // whichever business/agent/transport/hub profiles they've had approved.
  async findForUser(ownerId: number): Promise<CommerceProfile[]> {
    return this.repo.find({
      where: { ownerId },
      order: { createdAt: 'ASC' },
    });
  }

  // Every profile a user can ACT AS — their own, plus any profile they're
  // an active CommerceProfileMember of. This is what the profile switcher
  // uses (GET /profiles/mine): a hub's staff needs to see and switch into
  // that hub even though they don't own it. findForUser() above stays
  // owned-only — it backs public "which profiles does this account run"
  // lookups where membership shouldn't leak.
  async findAccessibleForUser(userId: number): Promise<CommerceProfile[]> {
    const owned = await this.findForUser(userId);
    const memberships = await this.memberRepo.find({
      where: { userId, isActive: true },
    });
    const memberProfileIds = memberships
      .map((m) => m.commerceProfileId)
      .filter((id) => !owned.some((p) => p.id === id));
    if (memberProfileIds.length === 0) return owned;
    const memberProfiles = await this.repo.find({
      where: { id: In(memberProfileIds) },
    });
    return [...owned, ...memberProfiles].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );
  }

  /** Home's "Biashara" tab (owner 2026-11-02): every public business, verified and most followed first. */
  async businessDirectory(limit = 40, offset = 0, kind?: string, sort: 'top' | 'newest' = 'top'): Promise<{ items: any[]; total: number }> {
    // Only identities that are public by nature; personal profiles and brands are never listed here.
    const LISTED = [CommerceProfileType.BUSINESS, CommerceProfileType.HUB, CommerceProfileType.AGENT,
      CommerceProfileType.SERVICE_PROVIDER, CommerceProfileType.TRANSPORT_PROVIDER] as string[];
    const type = kind && LISTED.includes(kind) ? kind : CommerceProfileType.BUSINESS;
    const [rows, total] = await this.repo.findAndCount({
      where: { type, status: CommerceProfileStatus.ACTIVE, hiddenFromPublic: false } as any,
      // Feed trays (owner 2026-11-16): newest first; the Biashara tab keeps verified and most followed first.
      order: (sort === 'newest' ? { createdAt: 'DESC', id: 'DESC' } : { isVerified: 'DESC', followersCount: 'DESC', id: 'ASC' }) as any,
      take: Math.min(Math.max(limit, 1), 60),
      skip: Math.max(offset, 0),
    });
    return {
      total,
      items: rows.map((p) => ({
        id: p.id, ownerId: p.ownerId, type: p.type, displayName: p.displayName, username: p.username, photoUrl: p.photoUrl,
        category: p.category, location: p.location, isVerified: p.isVerified, followersCount: p.followersCount,
        rating: (p as any).rating ?? null, reviewsCount: (p as any).reviewsCount ?? 0,
      })),
    };
  }

  async findForUserByType(
    ownerId: number,
    type: CommerceProfileType,
  ): Promise<CommerceProfile | null> {
    return this.repo.findOne({ where: { ownerId, type }, order: { id: 'ASC' } });
  }

  // The specific CommerceProfile linked to one Business entity — more
  // precise than findForUserByType(ownerId, BUSINESS) once an account can
  // run more than one Business (profile-architecture-audit-2026-08): that
  // lookup just grabs "the account's business profile," ambiguous the
  // moment there's more than one. Falls back to findForUserByType for
  // Business rows that predate the businessId link.
  async findByBusinessId(
    ownerId: number,
    businessId: number,
  ): Promise<CommerceProfile | null> {
    const linked = await this.repo.findOne({ where: { businessId } });
    if (linked) return linked;
    // Owner 2026-11-02 (two businesses on one account were mixed): the fallback is only for a
    // Business that predates the link. A business profile already linked to ANOTHER Business
    // of this account is never borrowed.
    const oldest = await this.findForUserByType(ownerId, CommerceProfileType.BUSINESS);
    if (oldest?.businessId && Number(oldest.businessId) !== Number(businessId)) return null;
    return oldest;
  }

  // Batch version of findForUserByType — for list endpoints (search
  // results, trending rails, discover feed) that need to attach each row's
  // own commerceProfileId without an N+1 query per row. Returns a Map
  // keyed by ownerId for easy lookup; owners with no profile of this type
  // are simply absent from the map.
  /**
   * Each listing with the identity behind it (owner 2026-10-26): the profile it was
   * posted as, else the owner's business profile; with the one verified rule
   * (identityVerified). Lets Soko cards show the right name and tick.
   */
  async attachListingIdentities<T extends { commerceProfileId?: number | null; seller?: any }>(
    items: T[],
  ): Promise<Array<T & { commerceProfile: { id: number; displayName: string; photoUrl: string | null; isVerified: boolean } | null }>> {
    const ids = [...new Set(items.map((i) => i.commerceProfileId).filter((x): x is number => !!x))];
    const owners = [...new Set(items.filter((i) => !i.commerceProfileId && i.seller?.id).map((i) => Number(i.seller.id)))];
    const [byIdList, byOwner] = await Promise.all([
      ids.length ? this.repo.find({ where: { id: In(ids) } }) : Promise.resolve([] as CommerceProfile[]),
      this.findMapForOwnersByType(owners, CommerceProfileType.BUSINESS),
    ]);
    const byId = new Map(byIdList.map((p) => [p.id, p]));
    return items.map((item) => {
      const p = (item.commerceProfileId ? byId.get(item.commerceProfileId) : null) || (item.seller?.id ? byOwner.get(Number(item.seller.id)) : null) || null;
      return {
        ...item,
        commerceProfile: p
          ? { id: p.id, displayName: p.displayName, photoUrl: p.photoUrl || null, isVerified: identityVerified(p, item.seller?.isOfficialStore) }
          : null,
      };
    });
  }

  async findMapForOwnersByType(
    ownerIds: number[],
    type: CommerceProfileType,
  ): Promise<Map<number, CommerceProfile>> {
    if (ownerIds.length === 0) return new Map();
    const profiles = await this.repo.find({
      where: { ownerId: In(ownerIds), type },
    });
    return new Map(profiles.map((p) => [p.ownerId, p]));
  }

  // Idempotent by design: if this owner already has a profile of this type
  // (checked by the caller passing a stable linkField/linkId), callers
  // should look it up first — this always creates. Used both by the live
  // approval flows and the one-time backfill script.
  async createProfile(params: {
    ownerId: number;
    type: CommerceProfileType;
    displayName: string;
    usernameSeed: string;
    photoUrl?: string | null;
    bio?: string | null;
    location?: string | null;
    category?: string | null;
    status?: CommerceProfileStatus;
    sellerProfileId?: number;
    businessId?: number;
    transportProviderId?: number;
    agentId?: number;
    superAgentId?: number;
  }): Promise<CommerceProfile> {
    const username = await this.generateUniqueUsername(params.usernameSeed);
    const saved = await this.repo.save(
      this.repo.create({
        ownerId: params.ownerId,
        type: params.type,
        username,
        displayName: params.displayName,
        photoUrl: params.photoUrl || null,
        bio: params.bio || null,
        location: params.location || null,
        category: params.category || null,
        status: params.status || CommerceProfileStatus.ACTIVE,
        sellerProfileId: params.sellerProfileId ?? null,
        businessId: params.businessId ?? null,
        transportProviderId: params.transportProviderId ?? null,
        agentId: params.agentId ?? null,
        superAgentId: params.superAgentId ?? null,
      }),
    );
    // This is the literal fix for bios never being searchable — e.g. a
    // business's declared "Seller of Hidden Camera, Voice Recorder and GPS"
    // now becomes part of what semantic search can actually match against.
    this.enrichAndIndex(saved).catch(() => {});
    this.activityEvents.record({
      eventType: 'PROFILE_CREATED',
      category: ActivityCategory.BUSINESS,
      actorId: params.ownerId,
      actorType: 'user',
      businessId: saved.id,
      targetType: 'commerce_profile',
      targetId: saved.id,
      metadata: { profileType: params.type },
    });
    return saved;
  }

  async updateStatus(
    id: number,
    status: CommerceProfileStatus,
  ): Promise<void> {
    await this.repo.update(id, { status });
  }

  // Attaches an existing SellerProfile to an existing CommerceProfile
  // without creating a new one — for an individual seller applying via
  // SellerService.apply(), whose selling eligibility belongs on their
  // ALREADY-EXISTING Personal profile (created at registration), not a
  // freshly spawned Business-type identity. Business-type sellers still
  // get sellerProfileId set at creation time via createProfile(); this is
  // the equivalent for reusing rather than creating.
  async linkSellerProfile(
    commerceProfileId: number,
    sellerProfileId: number,
  ): Promise<void> {
    await this.repo.update(commerceProfileId, { sellerProfileId });
  }

  // Used by every approve/reject/suspend flow (seller, transport, agent,
  // super-agent) to keep the linked CommerceProfile's status mirroring the
  // operational entity's own status, without each service needing to know
  // the CommerceProfile's own id — just the id of the record they already
  // approved. Silently no-ops if no linked profile exists yet (e.g. this
  // ran before the backfill caught up an old record).
  async syncStatusByLink(
    linkField:
      | 'sellerProfileId'
      | 'transportProviderId'
      | 'agentId'
      | 'superAgentId',
    linkId: number,
    status: CommerceProfileStatus,
  ): Promise<void> {
    await this.repo.update({ [linkField]: linkId } as any, { status });
  }

  // ── Following a specific profile ────────────────────────────────────────
  // Separate from every other CommerceProfile identity — Kened following
  // his own hub, or a buyer following Bishoo Intelligence Systems without
  // ever following Kened personally, has to be representable. followerId
  // is a User id (whoever's logged in), commerceProfileId is the exact
  // profile being followed, never the owning account.
  private async acceptsLegacyFollows(profile: CommerceProfile): Promise<boolean> {
    if (profile.type !== CommerceProfileType.BUSINESS || !profile.ownerId) return false;
    const legacyTarget = await this.findForUserByType(profile.ownerId, CommerceProfileType.BUSINESS);
    return legacyTarget?.id === profile.id;
  }

  async isFollowing(
    followerId: number | undefined,
    commerceProfileId: number,
  ): Promise<boolean> {
    if (!followerId) return false;
    const profile = await this.findById(commerceProfileId);
    const row = await this.followRepo.findOne({
      where: { followerId, commerceProfileId },
    });
    if (row) return true;

    // Transitional compatibility: legacy store follows represent following
    // the owner's BUSINESS profile. Read them here too so a profile page can
    // never render "Follow" while the next click actually unfollows.
    if (await this.acceptsLegacyFollows(profile)) {
      const legacy = await this.legacyFollowRepo.findOne({
        where: {
          follower: { id: followerId },
          seller: { id: profile.ownerId },
        },
      });
      return !!legacy;
    }
    return false;
  }

  async getCanonicalFollowersCount(commerceProfileId: number): Promise<number> {
    const profile = await this.findById(commerceProfileId);
    const rows = await this.followRepo.find({ where: { commerceProfileId } });
    const ids = new Set(rows.map((r) => r.followerId));
    if (await this.acceptsLegacyFollows(profile)) {
      const legacy = await this.legacyFollowRepo.find({
        where: { seller: { id: profile.ownerId } },
        relations: { follower: true },
      });
      legacy.forEach((r) => r.follower?.id && ids.add(r.follower.id));
    }
    return ids.size;
  }

  async toggleFollow(
    followerId: number,
    commerceProfileId: number,
  ): Promise<{ following: boolean; followersCount: number }> {
    const profileBefore = await this.findById(commerceProfileId);
    // The account-level self-follow guard on the legacy path
    // (StoreService.toggleFollow) never covered this profile-scoped path —
    // hitting POST /profiles/:id/follow directly on your own profile
    // silently created a real self-follow relationship (just skipped the
    // notification, which only masked it).
    if (profileBefore.ownerId === followerId) {
      throw new BadRequestException('Cannot follow your own profile');
    }

    const existing = await this.followRepo.findOne({
      where: { followerId, commerceProfileId },
    });
    const legacyExisting =
      await this.acceptsLegacyFollows(profileBefore)
        ? await this.legacyFollowRepo.findOne({
            where: {
              follower: { id: followerId },
              seller: { id: profileBefore.ownerId },
            },
          })
        : null;
    const wasFollowing = !!existing || !!legacyExisting;

    if (wasFollowing) {
      // Remove both representations if historical data contains both. One
      // user is one follower; duplicate storage must never require two taps.
      if (existing) {
        await this.followRepo.remove(existing);
        await this.repo.decrement({ id: commerceProfileId }, 'followersCount', 1);
      }
      if (legacyExisting && profileBefore.ownerId) {
        await this.legacyFollowRepo.remove(legacyExisting);
        await this.userRepo.decrement({ id: profileBefore.ownerId }, 'followersCount', 1);
      }
    } else {
      await this.followRepo.save(
        this.followRepo.create({ followerId, commerceProfileId }),
      );
      await this.repo.increment({ id: commerceProfileId }, 'followersCount', 1);
    }
    const profile = await this.findById(commerceProfileId);
    const canonicalFollowersCount = await this.getCanonicalFollowersCount(commerceProfileId);

    // Notify on a genuine new follow only, never on unfollow. Distinguish a
    // reciprocal follow-back (the profile owner already followed this
    // person first) from a cold new follow — same event, different
    // message, since "followed you back" is the thing that actually closes
    // the engagement loop for the ORIGINAL follower.
    if (!wasFollowing && profile.ownerId) {
      const follower = await this.userRepo.findOne({ where: { id: followerId } });
      const followerName = follower?.name || follower?.storeName || 'Mtumiaji';
      const alreadyFollowedBack = await this.isFollowedBy(commerceProfileId, followerId);
      const notify = alreadyFollowedBack
        ? this.notifService.followedBack(profile.ownerId, followerName, followerId)
        : this.notifService.newFollower(profile.ownerId, followerName, followerId, profile.displayName);
      notify.catch(() => {});
    }

    this.activityEvents.record({
      eventType: wasFollowing ? 'PROFILE_UNFOLLOWED' : 'PROFILE_FOLLOWED',
      category: ActivityCategory.SOCIAL,
      actorId: followerId,
      actorType: 'user',
      businessId: commerceProfileId,
      relatedUserId: profile.ownerId ?? null,
      targetType: 'commerce_profile',
      targetId: commerceProfileId,
    });

    return { following: !wasFollowing, followersCount: canonicalFollowersCount };
  }

  // Does this profile's owner already follow `viewerId` back (through
  // either follow system)? Powers the Follow/Following/Follow Back button
  // state — without this the frontend has no way to distinguish "no
  // relationship" from "they follow me but I haven't followed back",
  // which are two different buttons.
  async isFollowedBy(commerceProfileId: number, viewerId?: number): Promise<boolean> {
    if (!viewerId) return false;
    const profile = await this.findById(commerceProfileId);
    if (!profile.ownerId || profile.ownerId === viewerId) return false;
    // Outgoing follows are account-based. Mutual personal following must
    // never be inferred from a follow of somebody's business or hub.
    if (profile.type !== CommerceProfileType.PERSONAL) return false;
    const viewerPersonal = await this.findForUserByType(viewerId, CommerceProfileType.PERSONAL);
    return viewerPersonal ? this.isFollowing(profile.ownerId, viewerPersonal.id) : false;
  }

  async getFollowingProfilesForAccount(ownerId: number): Promise<CommerceProfile[]> {
    const direct = await this.followRepo.find({ where: { followerId: ownerId }, order: { id: 'DESC' } });
    const legacy = await this.legacyFollowRepo.find({
      where: { follower: { id: ownerId } }, relations: { seller: true }, order: { id: 'DESC' },
    });
    const ids = new Set(direct.map(row => row.commerceProfileId));
    for (const row of legacy) {
      if (!row.seller) continue;
      const target = await this.findForUserByType(row.seller.id, CommerceProfileType.BUSINESS);
      if (target) ids.add(target.id);
    }
    if (!ids.size) return [];
    const profiles = await this.repo.find({ where: { id: In([...ids]), status: CommerceProfileStatus.ACTIVE } });
    const byId = new Map(profiles.map(profile => [profile.id, profile]));
    return [...ids].map(id => byId.get(id)).filter((p): p is CommerceProfile => !!p);
  }

  async getFollowingCount(commerceProfileId: number): Promise<number> {
    const profile = await this.findById(commerceProfileId);
    return profile.ownerId ? (await this.getFollowingProfilesForAccount(profile.ownerId)).length : 0;
  }

  async getConnections(commerceProfileId: number, kind: 'followers' | 'following', viewerId?: number, page = 1, limit = 20) {
    const profile = await this.findById(commerceProfileId);
    page = Math.max(1, Math.floor(Number(page) || 1));
    limit = Math.min(50, Math.max(1, Math.floor(Number(limit) || 20)));
    let people: Array<{ ownerId: number; profileId: number | null; displayName: string; photoUrl: string | null; type: string }> = [];
    if (kind === 'following') {
      const targets = profile.ownerId ? await this.getFollowingProfilesForAccount(profile.ownerId) : [];
      people = targets.map(p => ({ ownerId: p.ownerId, profileId: p.id, displayName: p.displayName, photoUrl: p.photoUrl, type: p.type }));
    } else {
      const rows = await this.followRepo.find({ where: { commerceProfileId }, order: { id: 'DESC' } });
      const ids = new Set(rows.map(row => row.followerId));
      if (await this.acceptsLegacyFollows(profile)) {
        const legacy = await this.legacyFollowRepo.find({ where: { seller: { id: profile.ownerId } }, relations: { follower: true } });
        legacy.forEach(row => row.follower && ids.add(row.follower.id));
      }
      if (ids.size) {
        const [personal, users] = await Promise.all([
          this.repo.find({ where: { ownerId: In([...ids]), type: CommerceProfileType.PERSONAL, status: CommerceProfileStatus.ACTIVE } }),
          this.userRepo.find({ where: { id: In([...ids]) }, select: { id: true, name: true, avatarUrl: true } }),
        ]);
        const byOwner = new Map(personal.map(p => [p.ownerId, p]));
        const byUser = new Map(users.map(u => [u.id, u]));
        for (const id of ids) {
          const p = byOwner.get(id), u = byUser.get(id);
          if (!u && !p) continue;
          people.push({ ownerId: id, profileId: p?.id ?? null, displayName: p?.displayName || u?.name || 'Kentexa user', photoUrl: p?.photoUrl || u?.avatarUrl || null, type: 'personal' });
        }
      }
    }
    const items = people.slice((page - 1) * limit, page * limit);
    const enriched = await Promise.all(items.map(async item => ({
      ...item,
      isFollowing: item.profileId ? await this.isFollowing(viewerId, item.profileId) : false,
      isFollowedBy: item.profileId ? await this.isFollowedBy(item.profileId, viewerId) : false,
      isSelf: item.ownerId === viewerId,
    })));
    return { items: enriched, total: people.length, page, limit, hasMore: page * limit < people.length, followingScope: 'account' };
  }

  // ── Cross-system follow resolution (legacy `follow` ∪ CommerceProfileFollow) ──
  // Two follow systems exist side by side by design (see toggleFollow()
  // above vs. StoreService.toggleFollow(), which still writes to the legacy
  // account-level `follow` table for sellers with no BUSINESS profile).
  // Everything that needs "is X following seller Y" or "who follows seller
  // Y" goes through these so both systems stay readable without merging
  // their underlying rows.

  // True if `followerId` follows seller `sellerId` through EITHER system.
  async isFollowingSeller(
    followerId: number | undefined,
    sellerId: number,
  ): Promise<boolean> {
    if (!followerId) return false;
    const legacy = await this.legacyFollowRepo.findOne({
      where: { follower: { id: followerId }, seller: { id: sellerId } },
    });
    if (legacy) return true;
    const businessProfile = await this.findForUserByType(
      sellerId,
      CommerceProfileType.BUSINESS,
    );
    if (!businessProfile) return false;
    return this.isFollowing(followerId, businessProfile.id);
  }

  // Seller (account) ids that `followerId` follows through EITHER system —
  // legacy account-level follows, plus the owning account of any profile
  // they follow directly.
  //
  // Kept for callers that only need "does this account's content show up
  // at all" (e.g. isFollowingSeller's legacy branch) — NOT for filtering
  // feed content by profile identity. Use getFollowedProfiles() for that;
  // this method collapses profile-level follows down to the owning
  // account id, which is exactly the bug profile-architecture-audit-2026-08
  // found: following only someone's Personal profile still surfaced their
  // Business Moments in the Following feed, since the profile distinction
  // was discarded here before feed.service.ts ever saw it.
  async getFollowedSellerIds(followerId: number): Promise<number[]> {
    const [legacyRows, profileFollowRows] = await Promise.all([
      this.legacyFollowRepo.find({
        where: { follower: { id: followerId } },
        relations: { seller: true },
      }),
      this.followRepo.find({ where: { followerId } }),
    ]);
    const legacyIds = legacyRows.map((r) => r.seller.id);
    const profileIds = profileFollowRows.map((r) => r.commerceProfileId);
    let profileOwnerIds: number[] = [];
    if (profileIds.length > 0) {
      const profiles = await this.repo.find({ where: { id: In(profileIds) } });
      profileOwnerIds = profiles
        .map((p) => p.ownerId)
        .filter((id): id is number => !!id);
    }
    return [...new Set([...legacyIds, ...profileOwnerIds])];
  }

  // Profile-granular version for feed filtering — mirrors
  // getPostNotificationAudience()'s existing rule instead of discarding it:
  // a legacy account-level follow, or a direct follow of the account's
  // BUSINESS profile, means "show me everything this business posts"
  // (businessScopedIds, matched against BusinessFeedItem.businessId alone,
  // same as before — including legacy posts with no commerceProfileId).
  // Following any OTHER specific profile (e.g. Personal) means "show me
  // only that exact profile's posts" (profileScopedIds, matched against
  // BusinessFeedItem.commerceProfileId alone) — it must never also surface
  // that same account's Business Moments just because they share an owner.
  async getFollowedProfiles(
    followerId: number,
  ): Promise<{ businessScopedIds: number[]; profileScopedIds: number[] }> {
    const profiles = await this.getFollowingProfilesForAccount(followerId);
    const legacyRows = await this.legacyFollowRepo.find({ where: { follower: { id: followerId } }, relations: { seller: true } });
    const businessScopedIds: number[] = [];
    for (const row of legacyRows) {
      if (row.seller && !profiles.some(p => p.ownerId === row.seller.id && p.type === CommerceProfileType.BUSINESS)) {
        businessScopedIds.push(row.seller.id);
      }
    }
    // Explicit profile follows stay exact even for multiple businesses
    // owned by the same person. Only unmigrated legacy follows use owner ids.
    return { businessScopedIds: [...new Set(businessScopedIds)], profileScopedIds: profiles.map(p => p.id) };
  }

  // Audience (User ids) for a new post published under `postCommerceProfileId`
  // by account `sellerId`. Profile-scoped followers of that exact profile
  // always get notified. Legacy account-level followers only get notified
  // when the post was published under the account's own BUSINESS profile —
  // legacy follows predate multi-profile support and are treated as
  // "following the business", never as "following everything this account
  // does" (e.g. its owner's personal moments).
  async getPostNotificationAudience(
    sellerId: number,
    postCommerceProfileId: number | null | undefined,
  ): Promise<number[]> {
    if (!postCommerceProfileId) return [];

    const profileFollowRows = await this.followRepo.find({
      where: { commerceProfileId: postCommerceProfileId },
    });
    const profileFollowerIds = profileFollowRows.map((r) => r.followerId);

    let legacyFollowerIds: number[] = [];
    const businessProfile = await this.findForUserByType(
      sellerId,
      CommerceProfileType.BUSINESS,
    );
    if (businessProfile && businessProfile.id === postCommerceProfileId) {
      const legacyRows = await this.legacyFollowRepo.find({
        where: { seller: { id: sellerId } },
        relations: { follower: true },
      });
      legacyFollowerIds = legacyRows.map((r) => r.follower.id);
    }

    return [...new Set([...profileFollowerIds, ...legacyFollowerIds])];
  }

  // Detailed "stores I follow" list, merging both systems — used by
  // StoreService.getMyFollowedStores(). Without this, a follow that
  // toggleFollow() redirected onto CommerceProfileFollow (any seller with a
  // BUSINESS profile, i.e. most of them post-redirect) would silently stop
  // appearing in "who I follow" the moment it happened.
  async getFollowedStoresDetailed(followerId: number): Promise<
    { id: number; storeName: string; logo: string | null; followedAt: Date }[]
  > {
    const [legacyRows, profileFollowRows] = await Promise.all([
      this.legacyFollowRepo.find({
        where: { follower: { id: followerId } },
        relations: { seller: true },
      }),
      this.followRepo.find({ where: { followerId } }),
    ]);

    const legacy = legacyRows.map((f) => ({
      id: f.seller.id,
      storeName: f.seller.storeName || f.seller.name || 'Muuzaji',
      logo: f.seller.logo,
      followedAt: f.createdAt,
    }));

    let profileEntries: typeof legacy = [];
    if (profileFollowRows.length > 0) {
      const profileIds = profileFollowRows.map((r) => r.commerceProfileId);
      const profiles = await this.repo.find({ where: { id: In(profileIds) } });
      const rowByProfileId = new Map(
        profileFollowRows.map((r) => [r.commerceProfileId, r]),
      );
      profileEntries = profiles
        .filter((p) => !!p.ownerId)
        .map((p) => ({
          id: p.ownerId as number,
          storeName: p.displayName,
          logo: p.photoUrl,
          followedAt: rowByProfileId.get(p.id)?.createdAt || new Date(),
        }));
    }

    const merged = new Map<number, (typeof legacy)[number]>();
    for (const entry of [...legacy, ...profileEntries]) {
      const existing = merged.get(entry.id);
      if (!existing || entry.followedAt > existing.followedAt) {
        merged.set(entry.id, entry);
      }
    }
    return [...merged.values()].sort(
      (a, b) => b.followedAt.getTime() - a.followedAt.getTime(),
    );
  }

  // Detailed "who follows me" list, merging both systems — used by
  // StoreService.getMyFollowers(). Same reasoning as getFollowedStoresDetailed
  // above, mirrored for the seller's own side of the relationship.
  async getSellerFollowersDetailed(sellerId: number): Promise<
    {
      id: number;
      name: string;
      logo: string | null;
      role: string;
      followedAt: Date;
    }[]
  > {
    const legacyRows = await this.legacyFollowRepo.find({
      where: { seller: { id: sellerId } },
      relations: { follower: true },
      order: { createdAt: 'DESC' },
    });
    const legacy = legacyRows
      .filter((f) => f.follower)
      .map((f) => ({
        id: f.follower.id,
        name: f.follower.storeName || f.follower.name || 'KenteXa user',
        logo: f.follower.logo,
        role: f.follower.role,
        followedAt: f.createdAt,
      }));

    let profileEntries: typeof legacy = [];
    const businessProfile = await this.findForUserByType(
      sellerId,
      CommerceProfileType.BUSINESS,
    );
    if (businessProfile) {
      const rows = await this.followRepo.find({
        where: { commerceProfileId: businessProfile.id },
      });
      if (rows.length > 0) {
        const followerUsers = await this.userRepo.find({
          where: { id: In(rows.map((r) => r.followerId)) },
        });
        const rowByFollowerId = new Map(rows.map((r) => [r.followerId, r]));
        profileEntries = followerUsers.map((u) => ({
          id: u.id,
          name: u.storeName || u.name || 'KenteXa user',
          logo: u.logo,
          role: u.role,
          followedAt: rowByFollowerId.get(u.id)?.createdAt || new Date(),
        }));
      }
    }

    const merged = new Map<number, (typeof legacy)[number]>();
    for (const entry of [...legacy, ...profileEntries]) {
      const existing = merged.get(entry.id);
      if (!existing || entry.followedAt > existing.followedAt) {
        merged.set(entry.id, entry);
      }
    }
    return [...merged.values()].sort(
      (a, b) => b.followedAt.getTime() - a.followedAt.getTime(),
    );
  }

  // Rolling-average rating + count, called once per new review (Review or
  // ProductReview) that gets a commerceProfileId stamped on it. Same
  // "denormalized, kept in sync by the services that own Follow/Review
  // writes" contract the entity's own comment describes — this is the
  // Review half of that (toggleFollow above is the Follow half).
  async recordReview(commerceProfileId: number, rating: number): Promise<void> {
    const profile = await this.findById(commerceProfileId);
    const newCount = profile.reviewsCount + 1;
    const newAverage =
      (Number(profile.rating) * profile.reviewsCount + rating) / newCount;
    await this.repo.update(commerceProfileId, {
      reviewsCount: newCount,
      rating: Number(newAverage.toFixed(2)),
    });
  }

  // Reviews scoped to THIS profile — merges the two separate review tables
  // (Review, keyed to a seller account's storefront checkout; ProductReview,
  // keyed to an individual product) into one normalized, newest-first list.
  // Only rows with commerceProfileId set are returned — reviews written
  // before this feature existed have no profile to correctly attribute to,
  // so they're omitted here rather than guessed at (same rule Stage 3 used
  // for feed posts, just inverted: there, untagged posts stayed visible
  // everywhere; here, untagged reviews aren't scoped to any one profile so
  // they can't appear on this profile-specific list at all).
  async getReviews(commerceProfileId: number, limit = 30) {
    const [storeReviews, productReviews] = await Promise.all([
      this.reviewRepo.find({
        where: { commerceProfileId },
        relations: { buyer: true },
        order: { createdAt: 'DESC' },
        take: limit,
      }),
      this.productReviewRepo.find({
        where: { commerceProfileId },
        order: { createdAt: 'DESC' },
        take: limit,
      }),
    ]);

    const normalized = [
      ...storeReviews.map((r) => ({
        id: `store-${r.id}`,
        rating: r.rating,
        comment: r.comment,
        reviewerName: r.buyer?.name || 'Kentexa user',
        reviewerPhoto: r.buyer?.avatarUrl || null,
        createdAt: r.createdAt,
      })),
      ...productReviews.map((r) => ({
        id: `product-${r.id}`,
        rating: r.rating,
        comment: r.comment,
        reviewerName: r.reviewer?.name || 'Kentexa user',
        reviewerPhoto: r.reviewer?.avatarUrl || null,
        createdAt: r.createdAt,
      })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return normalized.slice(0, limit);
  }

  // ── Team management ────────────────────────────────────────────────────
  // Direct generalization of SellerService's getTeamMembers/inviteTeamMember/
  // updateTeamMember/removeTeamMember (src/seller/seller.service.ts) — same
  // shape, keyed by commerceProfileId instead of sellerId so it works for
  // any profile type (hub staff, transport company staff), not just sellers.
  async getMembers(commerceProfileId: number): Promise<CommerceProfileMember[]> {
    return this.memberRepo.find({
      where: { commerceProfileId, isActive: true },
      relations: { user: true },
      order: { createdAt: 'ASC' },
    });
  }

  async inviteMember(
    commerceProfileId: number,
    dto: { phone: string; role: string; permissions: Record<string, boolean> },
  ): Promise<CommerceProfileMember> {
    const profile = await this.findById(commerceProfileId);
    const user = await this.userRepo.findOne({ where: { phone: dto.phone } });
    if (!user) {
      throw new NotFoundException(
        `No user found with phone ${dto.phone}. Ask them to register first.`,
      );
    }
    if (user.id === profile.ownerId) {
      throw new BadRequestException("You can't add yourself.");
    }
    const existing = await this.memberRepo.findOne({
      where: { commerceProfileId, userId: user.id, isActive: true },
    });
    if (existing) {
      throw new BadRequestException(
        'This person is already on the team.',
      );
    }
    return this.memberRepo.save(
      this.memberRepo.create({
        commerceProfileId,
        userId: user.id,
        role: dto.role || 'staff',
        permissions: dto.permissions || {},
      }),
    );
  }

  async updateMember(
    commerceProfileId: number,
    memberId: number,
    dto: { role?: string; permissions?: Record<string, boolean>; isActive?: boolean },
  ): Promise<CommerceProfileMember> {
    const member = await this.memberRepo.findOne({
      where: { id: memberId, commerceProfileId },
    });
    if (!member) throw new NotFoundException('Team member not found');
    if (dto.role !== undefined) member.role = dto.role;
    if (dto.permissions !== undefined) member.permissions = dto.permissions;
    if (dto.isActive !== undefined) member.isActive = dto.isActive;
    const saved = await this.memberRepo.save(member);
    await this.syncSellerTeam(saved);
    return saved;
  }

  async removeMember(commerceProfileId: number, memberId: number): Promise<void> {
    const member = await this.memberRepo.findOne({
      where: { id: memberId, commerceProfileId },
    });
    if (!member) throw new NotFoundException('Team member not found');
    member.isActive = false;
    await this.memberRepo.save(member);
    await this.syncSellerTeam(member);
  }

  /**
   * Timu (this profile team) and the seller team the POS and seller tools check must say the same
   * thing (owner 2026-11-03). The owner of the profile is the seller. Switching someone off here
   * switches them off there too, unless they are still active on another profile of the same owner.
   */
  private async syncSellerTeam(member: CommerceProfileMember): Promise<void> {
    const q = (sql: string, params: unknown[]) => this.memberRepo.manager.query(sql, params);
    const [cp] = await q(`SELECT "ownerId" FROM public.commerce_profile WHERE id = $1::int`, [member.commerceProfileId]);
    if (!cp || Number(cp.ownerId) === Number(member.userId)) return;
    const perms = JSON.stringify(member.permissions || {});
    if (member.isActive) {
      const [row] = await q(`UPDATE public.business_team_member SET role = $3::varchar, permissions = $4::jsonb, "isActive" = true, "updatedAt" = now()
        WHERE seller_id = $1::int AND user_id = $2::int RETURNING id`, [cp.ownerId, member.userId, member.role, perms]);
      if (!row) {
        await q(`INSERT INTO public.business_team_member (seller_id, user_id, role, permissions, "isActive", "joinedAt", "createdAt", "updatedAt")
          VALUES ($1::int, $2::int, $3::varchar, $4::jsonb, true, now(), now(), now())`, [cp.ownerId, member.userId, member.role, perms]);
      }
      return;
    }
    const [other] = await q(`SELECT 1 AS ok FROM public.commerce_profile_member m JOIN public.commerce_profile p ON p.id = m."commerceProfileId"
      WHERE p."ownerId" = $1::int AND m."userId" = $2::int AND m."isActive" = true AND m.id <> $3::int`, [cp.ownerId, member.userId, member.id]);
    if (other?.ok) return;
    await q(`UPDATE public.business_team_member SET "isActive" = false, "updatedAt" = now() WHERE seller_id = $1::int AND user_id = $2::int`, [cp.ownerId, member.userId]);
  }

  async updatePublicFields(
    id: number,
    dto: Partial<
      Pick<
        CommerceProfile,
        'displayName' | 'username' | 'photoUrl' | 'coverImage' | 'bio' | 'location'
      >
    >,
  ): Promise<CommerceProfile> {
    if (dto.username !== undefined) {
      const username = dto.username
        .toLowerCase()
        .trim()
        .replace(/^@+/, '')
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 24);
      if (username.length < 3) {
        throw new BadRequestException('Username must be at least 3 characters');
      }
      if (RESERVED_USERNAMES.has(username)) {
        throw new BadRequestException('This username is reserved');
      }
      const existing = await this.repo.findOne({ where: { username } });
      if (existing && existing.id !== id) {
        throw new ConflictException('This username is already taken');
      }
      dto.username = username;
    }
    await this.repo.update(id, dto);
    const updated = await this.findById(id);
    this.enrichAndIndex(updated).catch(() => {});
    return updated;
  }
}
