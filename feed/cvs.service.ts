/**
 * CvsService — Commerce Value Score engine
 * Place at: src/feed/cvs.service.ts
 *
 * Computes and updates CVS whenever a commerce action fires.
 * CVS = Purchases×10 + Shipments×8 + Saves×3 + Comments×2 + Shares×1 + Views×0.5
 */
import { Injectable, Logger, BadRequestException, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In, Brackets, LessThan } from 'typeorm';
import { BusinessFeedItem } from '../business/entities/business-feed-item.entity';
import {
  PostEngagement,
  EngagementType,
  CVS_WEIGHTS,
} from './entities/post-engagement.entity';
import { Classified } from '../classifieds/entities/classified.entity';
import { Product } from '../products/entities/products.entity';
import { ServiceAd } from '../services/entities/service-ad.entity';
import { pickRelatedAds, expandTopicText } from './related-ads';
import { PUBLIC_SERVICE_AD } from '../services/service-ad-visibility';
import { RELATED_AD_SQL, RELATED_PRODUCT_SQL, RELATED_SERVICE_SQL, firstImages } from './related-candidates';
import { TransportRoute } from '../transport/entities/transport-route.entity';

// Which linkedEntityType values get the "unified comment thread" treatment
// (a Moment's comments ARE that entity's own comment/review thread, keyed
// by entityType+entityId with no postId — see getComments()/postComment()
// below). 'business' (added for the identity-verification-era Super Agent
// self-tag — CreateMomentModal.js) is deliberately excluded: nothing else
// in the app reads entityType==='business' comments, so unifying onto it
// would silently orphan every comment left on a business-tagged Moment
// (stored with postId:null, invisible everywhere). A business-tagged
// Moment's comments stay on the plain per-post thread instead, exactly
// like an untagged Moment or a Looking For post already does.
const UNIFIED_THREAD_ENTITY_TYPES = new Set(['product', 'classified', 'service', 'route']);
import { ProviderAvailability } from '../transport/entities/provider-availability.entity';
import { ProviderStatus } from '../transport/entities/transport-provider.entity';
import {
  PostComment,
  PostCommentType,
  PurchaseVerification,
} from './entities/post-comment.entity';
import { User } from '../users/entities/user.entity';
import { CommerceProfile, CommerceProfileType } from '../commerce-profiles/entities/commerce-profile.entity';
import { momentActorFields, identityVerified } from '../commerce-profiles/moment-actor';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { WriterWeekService } from './writer-week.service';
import { PostViewsService } from './post-views.service';
import { EntityOwnerResolver } from './engagements.controller';
import { PurchaseVerificationService } from './comment-support.service';
import { SeriesService } from './series.service';
import { CommerceProfilesService } from '../commerce-profiles/commerce-profiles.service';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';
import { stripLegacyPriceOverlay } from './utils/strip-legacy-overlay.util';
import { NOT_FROM_HIDDEN_PROFILE, NOT_MUTED_BY_VIEWER, VISIBLE_TO_VIEWER } from '../commerce-profiles/public-visibility';
import { moderateCommentBody } from './comment-moderation';
import { AiService } from '../ai/ai.service';
import { AiPromptTemplateService } from '../ai/ai-prompt-templates.service';

/** A new order each call (Fisher-Yates); used only to rotate posts already seen. */
const shuffle = <T>(list: T[]): T[] => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

@Injectable()
export class CvsService {
  private readonly logger = new Logger(CvsService.name);

  constructor(
    @InjectRepository(BusinessFeedItem)
    private feedRepo: Repository<BusinessFeedItem>,
    @InjectRepository(PostEngagement)
    private engageRepo: Repository<PostEngagement>,
    @InjectRepository(PostComment) private commentRepo: Repository<PostComment>,
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(Classified)
    private classifiedRepo: Repository<Classified>,
    @InjectRepository(Product) private productRepo: Repository<Product>,
    @InjectRepository(ServiceAd) private serviceAdRepo2: Repository<ServiceAd>,
    @InjectRepository(TransportRoute)
    private routeRepo: Repository<TransportRoute>,
    @InjectRepository(ProviderAvailability)
    private availabilityRepo: Repository<ProviderAvailability>,
    @InjectRepository(CommerceProfile)
    private commerceProfileRepo: Repository<CommerceProfile>,
    private readonly notifService: InAppNotificationService,
    private readonly owners: EntityOwnerResolver,
    private readonly purchaseVerification: PurchaseVerificationService,
    private readonly commerceProfiles: CommerceProfilesService,
    private readonly activityEvents: ActivityEventService,
    // Phase A: feed comments get the same AI moderation as entity comments. Optional so
    // hand-built test instances keep constructing; missing = fail open (no flag).
    @Optional() private readonly aiService?: AiService,
    @Optional() private readonly aiPrompts?: AiPromptTemplateService,
    // Mwandishi wa Wiki: the gold label on the writer of the week's posts.
    @Optional() private readonly writerWeek?: WriterWeekService,
    // Post views (owner 2026-11-16): guests are added to the signed-in readers.
    @Optional() private readonly postViews?: PostViewsService,
    // "Endelea na mfululizo": the next episodes of the series this post belongs to. Optional; missing = no series block.
    @Optional() private readonly series?: SeriesService,
  ) {}

  /** A post the viewer may not see answers "not found" (phase A: followers-only posts). */
  private async assertCanSeePost(postId: number, viewerId: number | null | undefined): Promise<void> {
    const rows: any[] = await this.feedRepo.createQueryBuilder('f')
      .select('f.id', 'id')
      .where('f.id = :postId', { postId })
      // Archived (deleted) posts take no comments, likes or views.
      .andWhere('f.isActive = true')
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 })
      .getRawMany();
    if (!rows.length) throw new NotFoundException('Chapisho halipatikani.');
  }

  // ── Record engagement + update CVS ───────────────────────────────────────
  async engage(
    userId: number,
    postId: number,
    type: EngagementType,
  ): Promise<{
    toggled: boolean;
    newCvs: number;
  }> {
    // VIEW is always recorded (no toggle), but only for a post this viewer may see.
    // A view on a hidden or archived post is quietly not recorded (no error to the app).
    if (type === EngagementType.VIEW) {
      try {
        await this.assertCanSeePost(postId, userId);
      } catch {
        return { toggled: false, newCvs: 0 };
      }
      await this.engageRepo
        .save(this.engageRepo.create({ userId, postId, type }))
        .catch(() => {}); // ignore duplicate
      await this.recalculate(postId);
      return { toggled: true, newCvs: 0 };
    }

    // Phase C (2026-11-02): the heart, the bookmark and a share act only on a post the
    // person may see (a followers-only post answers "not found" to anyone else).
    await this.assertCanSeePost(postId, userId);
    // Phase F: only a post for everyone (Wote) can be reposted; reposting a followers-only
    // post would show it outside its audience.
    if (type === EngagementType.REPOST) {
      const target = await this.feedRepo.findOne({ where: { id: postId } });
      if (target && target.visibility && target.visibility !== 'public') {
        throw new BadRequestException('Chapisho la wanaofuata tu haliwezi kusambazwa.');
      }
    }

    const existing = await this.engageRepo.findOne({
      where: { userId, postId, type },
    });
    // A share is a fact that happened: it is counted once per person and never undone
    // by sharing again (it used to toggle, so a second share removed the first).
    if (type === EngagementType.SHARE && existing) {
      return { toggled: true, newCvs: await this.recalculate(postId) };
    }
    // Like and save toggle (heart on/off, bookmark on/off); purchase/shipment unchanged.
    if (existing) {
      await this.engageRepo.delete(existing.id);
    } else {
      await this.engageRepo.save(
        this.engageRepo.create({ userId, postId, type }),
      );
    }

    const newCvs = await this.recalculate(postId);
    const toggled = !existing;

    // Notify the post owner on a brand-new save (not on unsave)
    if (toggled && (type === EngagementType.SAVE || type === EngagementType.LIKE)) {
      this.notifyOwnerOfPost(userId, postId, type === EngagementType.LIKE ? 'like' : 'save').catch(() => {});
    }

    // Layer 1 activity trail — a genuine new SAVE/SHARE only, never an
    // un-save/un-share. VIEW is deliberately excluded: every call creates
    // a fresh PostEngagement row (no dedup), so it's already a deterministic
    // counter (`post.viewCount`, Layer 2) — logging one CONTENT event per
    // view would just be noise at any real traffic volume. COMMENT is
    // covered by addComment()'s own event; PURCHASE/SHIPMENT are commerce
    // facts already in the Order event trail.
    const EVENT_FOR: Partial<Record<EngagementType, string>> = {
      [EngagementType.SAVE]: 'MOMENT_SAVED',
      [EngagementType.SHARE]: 'MOMENT_SHARED',
      [EngagementType.LIKE]: 'MOMENT_LIKED',
      [EngagementType.REPOST]: 'MOMENT_REPOSTED',
    };
    if (toggled && EVENT_FOR[type]) {
      const post = await this.feedRepo.findOne({ where: { id: postId } });
      if (post) {
        this.activityEvents.record({
          eventType: EVENT_FOR[type] as string,
          category: ActivityCategory.CONTENT,
          actorId: userId,
          businessId: post.businessId,
          targetType: 'moment',
          targetId: postId,
          relatedBusinessId: post.businessId,
          metadata: { commerceProfileId: (post as any).commerceProfileId || null },
        });
      }
    }

    return { toggled, newCvs };
  }

  // ── Add comment (optionally an "I Have This" offer reply) ─────────────────
  async addComment(
    userId: number,
    postId: number,
    body: string,
    parentId?: number,
    offer?: { entityType: string; entityId: number },
    extra?: {
      type?: PostCommentType;
      rating?: number;
      media?: { url: string; type: 'image' | 'video' }[];
      offlinePurchaseClaim?: boolean;
    },
    commerceProfileId?: number | null,
  ): Promise<any> {
    // ── Unification: if this Moment is tagged to a real product/listing/
    // service, its comment thread IS that entity's own thread — not a
    // separate one. A review left here shows up on ProductDetail.js too,
    // and vice versa, because it's literally the same rows.
    await this.assertCanSeePost(postId, userId);
    const post = await this.feedRepo.findOne({ where: { id: postId } });
    const linked =
      post?.linkedEntityType &&
      post?.linkedEntityId &&
      UNIFIED_THREAD_ENTITY_TYPES.has(post.linkedEntityType)
        ? { entityType: post.linkedEntityType, entityId: post.linkedEntityId }
        : null;
    // #374 D: a moderator closed replies on this post.
    if ((post as any)?.repliesLocked) throw new BadRequestException('Majibu ya chapisho hili yamefungwa.');

    const type = extra?.type || PostCommentType.COMMENT;
    if (type === PostCommentType.REVIEW && !linked) {
      throw new BadRequestException(
        'Reviews can only be posted on a Moment tagged to a product, listing, or service.',
      );
    }
    if (type === PostCommentType.REVIEW && !extra?.rating) {
      throw new BadRequestException(
        'A star rating (1-5) is required for a review.',
      );
    }
    if (
      type === PostCommentType.REVIEW &&
      !body?.trim() &&
      !extra?.media?.length
    ) {
      throw new BadRequestException('A review needs text or a photo/video.');
    }

    let offerEntityType: string | null = null;
    let offerEntityId: number | null = null;
    if (offer?.entityType && offer?.entityId) {
      // Only allow tagging something the replier actually owns —
      // otherwise anyone could falsely claim to have a product.
      const owned = await this.owners.resolve(offer.entityType, offer.entityId);
      if (owned && owned.ownerId === userId) {
        offerEntityType = offer.entityType;
        offerEntityId = offer.entityId;
      }
    }

    const purchaseVerification =
      type === PostCommentType.REVIEW && linked
        ? await this.purchaseVerification.resolve(
            userId,
            linked.entityType,
            linked.entityId,
            extra?.offlinePurchaseClaim,
          )
        : PurchaseVerification.NONE;

    // Same AI moderation as /comments (comment-moderation.ts): blocked is refused, flagged is
    // kept with its flag for review. Fails open.
    const { moderationFlag, moderationReason } = await moderateCommentBody(this.aiService, this.aiPrompts, body);

    const comment = await this.commentRepo.save(
      this.commentRepo.create({
        moderationFlag,
        moderationReason,
        // Linked → store under the entity (unified thread). Not linked
        // (plain Moment, Looking For) → keep the original postId-only thread.
        postId: linked ? null : postId,
        entityType: linked ? linked.entityType : null,
        entityId: linked ? linked.entityId : null,
        authorId: userId,
        commerceProfileId: commerceProfileId || null,
        body: body?.trim() || null,
        parentId: parentId || null,
        type,
        rating: type === PostCommentType.REVIEW ? extra!.rating! : null,
        media: extra?.media?.length ? extra.media : null,
        purchaseVerification,
        offerEntityType,
        offerEntityId,
      }),
    );

    // Comment engagement + CVS recalculation always credit the Moment's
    // own postId, regardless of where the comment row itself is stored —
    // the Moment should still get "more active" for the activity it drove.
    await this.engageRepo
      .save(
        this.engageRepo.create({
          userId,
          postId,
          type: EngagementType.COMMENT,
        }),
      )
      .catch(() => {});

    await this.recalculate(postId);

    // Notify post author (fire-and-forget, never blocks the response)
    if (offerEntityType) {
      this.notifyOwnerOfPost(userId, postId, 'offer', body, commerceProfileId).catch(() => {});
    } else {
      this.notifyOwnerOfPost(userId, postId, 'comment', body, commerceProfileId).catch(() => {});
    }

    // Layer 1 activity trail. An offer reply (tagging one of the replier's
    // own listings against a NEED/LOOKING_FOR post) is a materially
    // different fact than a plain comment — the moment a NEED gets a real
    // answer — so it gets its own event type rather than folding into
    // MOMENT_COMMENTED.
    this.activityEvents.record({
      eventType: offerEntityType ? 'MOMENT_OFFER_SENT' : 'MOMENT_COMMENTED',
      category: ActivityCategory.CONTENT,
      actorId: userId,
      actorProfileId: commerceProfileId || null,
      businessId: post?.businessId ?? null,
      targetType: 'moment',
      targetId: postId,
      relatedBusinessId: post?.businessId ?? null,
      metadata: {
        commentId: comment.id,
        ...(offerEntityType ? { offerEntityType, offerEntityId } : {}),
      },
    });

    const saved = (await this.commentRepo.findOne({
      where: { id: comment.id },
      relations: { author: true },
    })) as PostComment;

    return this.attachOfferCards([saved]).then((r) => r[0]);
  }

  // ── Enrich comments (and their replies) with resolved offer card data ────
  private async attachOfferCards(comments: PostComment[]): Promise<any[]> {
    const flat: PostComment[] = [];
    comments.forEach((c) => {
      flat.push(c);
      (c.replies || []).forEach((r) => flat.push(r));
    });

    const tagged = flat.filter((c) => c.offerEntityType && c.offerEntityId);
    const cards = await Promise.all(
      tagged.map((c) =>
        this.owners.resolveOfferCard(
          c.offerEntityType as string,
          c.offerEntityId as number,
        ),
      ),
    );
    const cardMap = new Map<string, any>();
    tagged.forEach((c, i) => {
      if (cards[i])
        cardMap.set(`${c.offerEntityType}-${c.offerEntityId}`, cards[i]);
    });

    // Resolve which CommerceProfile each commenter was acting as, so the
    // thread shows the business/agent/etc. identity they actually commented
    // as — not always their personal account, the same identity-bleed gap
    // "Sold by" links and the Home feed had before this pass.
    const profileIds = [
      ...new Set(
        flat.map((c) => c.commerceProfileId).filter((id): id is number => !!id),
      ),
    ];
    const profiles = profileIds.length
      ? await this.commerceProfileRepo.find({ where: { id: In(profileIds) } })
      : [];
    const profileMap = new Map(profiles.map((p) => [p.id, p]));

    const enrich = (c: PostComment): any => ({
      ...c,
      offerCard:
        c.offerEntityType && c.offerEntityId
          ? cardMap.get(`${c.offerEntityType}-${c.offerEntityId}`) || null
          : null,
      commerceProfile: c.commerceProfileId
        ? (() => {
            const p = profileMap.get(c.commerceProfileId);
            return p
              ? {
                  id: p.id,
                  type: p.type,
                  username: p.username,
                  displayName: p.displayName,
                  photoUrl: p.photoUrl,
                }
              : null;
          })()
        : null,
      replies: (c.replies || []).map(enrich),
    });
    return comments.map(enrich);
  }

  // ── Notify a real feed post's owner about a save or comment ──────────────
  private async notifyOwnerOfPost(
    actorId: number,
    postId: number,
    kind: 'save' | 'like' | 'comment' | 'offer',
    commentBody?: string,
    actorCommerceProfileId?: number | null,
  ): Promise<void> {
    const post = await this.feedRepo.findOne({ where: { id: postId } });
    if (!post || post.businessId === actorId) return; // don't notify yourself

    const actor = await this.userRepo.findOne({ where: { id: actorId } });
    // The actor's own acting-as profile (stored on the comment, when this
    // fires for a comment/offer) wins over their raw account name.
    const actorProfile = actorCommerceProfileId
      ? await this.commerceProfileRepo.findOne({ where: { id: actorCommerceProfileId } }).catch(() => null)
      : null;
    const actorName = actorProfile?.displayName || actor?.storeName || actor?.name || 'Someone';
    const postTitle = post.title || 'your post';
    // Which specific profile owns this post — without it, tapping the
    // notification falls back to CommerceProfile.js's ambiguous-bare-id
    // default (the owner's personal profile), regardless of which of the
    // owner's profiles this post actually belongs to.
    const ownerCommerceProfileId = (post as any).commerceProfileId || undefined;

    // Phase C (2026-11-02): a like or a save opens the post itself (PostDetail-{id}).
    if (kind === 'like' || kind === 'save') {
      await this.notifService.notify({
        userId: post.businessId,
        type: kind,
        title: kind === 'like' ? 'Amependa chapisho lako' : 'Amehifadhi chapisho lako',
        body: `${actorName}: "${postTitle}"`,
        actionPage: 'PostDetail',
        actionParam: String(postId),
        actionCommerceProfileId: ownerCommerceProfileId,
      });
    } else if (kind === 'offer') {
      // A seller replied to a Looking For post with a matching item —
      // this is the moment that actually closes the loop for the buyer.
      await this.notifService.notify({
        userId: post.businessId,
        type: 'offer',
        title: 'Kuna mwenye unachotafuta',
        body: `${actorName} ana bidhaa inayolingana na "${postTitle}"`,
        actionPage: 'PostDetail',
        actionParam: `${postId}-comments`,
        actionCommerceProfileId: ownerCommerceProfileId,
      });
    } else {
      const preview =
        (commentBody || '').slice(0, 60) +
        ((commentBody || '').length > 60 ? '...' : '');
      await this.notifService.notify({
        userId: post.businessId,
        type: 'comment',
        title: 'Maoni mapya',
        body: `${actorName}: "${preview}"`,
        // Phase C: opens the post page with its comments.
        actionPage: 'PostDetail',
        actionParam: `${postId}-comments`,
        actionCommerceProfileId: ownerCommerceProfileId,
      });
    }
  }

  // ── Get comments for a post ───────────────────────────────────────────────
  // Unified: a Moment tagged to a real entity reads that entity's own
  // thread — same reviews/questions/comments a product/listing/service
  // page shows, not a separate Moment-only list.
  async getComments(postId: number, viewerId?: number | null, page?: { limit?: number; before?: number }): Promise<any[]> {
    await this.assertCanSeePost(postId, viewerId);
    const post = await this.feedRepo.findOne({ where: { id: postId } });
    const linked =
      post?.linkedEntityType &&
      post?.linkedEntityId &&
      UNIFIED_THREAD_ENTITY_TYPES.has(post.linkedEntityType)
        ? { entityType: post.linkedEntityType, entityId: post.linkedEntityId }
        : null;

    const baseWhere = linked
      ? { entityType: linked.entityType, entityId: linked.entityId, parentId: IsNull(), isDeleted: false }
      : { postId, parentId: IsNull(), isDeleted: false };
    const relations = { author: true, replies: { author: true, replies: { author: true } } };
    // Live discussions (owner approved 2026-12-14): the newest `limit` top-level comments, or the
    // `limit` before comment `before`, still oldest first. Without `limit` the whole list, as before.
    const comments = page?.limit
      ? (await this.commentRepo.find({
          where: page.before ? { ...baseWhere, id: LessThan(page.before) } : baseWhere,
          relations,
          order: { id: 'DESC' },
          take: Math.min(Math.max(1, page.limit), 100),
        })).reverse()
      : await this.commentRepo.find({ where: baseWhere, relations, order: { createdAt: 'ASC' } });
    // #374 C: one level of replies under each comment. A reply to a reply (older clients) is
    // shown in its comment's thread instead of being lost, in time order.
    comments.forEach((c) => {
      const flat: PostComment[] = [];
      (c.replies || []).forEach((r) => {
        flat.push(r);
        (r.replies || []).forEach((rr) => flat.push(rr));
        delete (r as any).replies;
      });
      c.replies = flat.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
    });
    const enriched = await this.attachOfferCards(comments);
    return this.markLikedByViewer(enriched, viewerId);
  }

  /** #374 C: `likedByMe` on each comment and reply ("Penda" = the helpful vote). */
  private async markLikedByViewer(comments: any[], viewerId?: number | null): Promise<any[]> {
    const ids: number[] = [];
    comments.forEach((c) => {
      ids.push(c.id);
      (c.replies || []).forEach((r: any) => ids.push(r.id));
    });
    let liked = new Set<number>();
    if (viewerId && ids.length) {
      try {
        const rows: { commentId: number }[] = await this.commentRepo.query(
          'SELECT "commentId" FROM post_comment_helpful_vote WHERE "userId" = $1 AND "commentId" = ANY($2)',
          [viewerId, ids],
        );
        liked = new Set(rows.map((r) => Number(r.commentId)));
      } catch {
        liked = new Set();
      }
    }
    const mark = (c: any) => ({ ...c, likedByMe: liked.has(c.id), helpfulCount: Number(c.helpfulCount || 0) });
    return comments.map((c) => ({ ...mark(c), replies: (c.replies || []).map(mark) }));
  }

  // ── Delete comment ────────────────────────────────────────────────────────
  async deleteComment(userId: number, commentId: number): Promise<void> {
    const c = await this.commentRepo.findOne({ where: { id: commentId } });
    if (!c) return;
    if (c.authorId !== userId) return; // can only delete own
    c.isDeleted = true;
    c.body = '[Deleted]';
    await this.commentRepo.save(c);
  }

  // ── Recalculate CVS for a post ────────────────────────────────────────────
  async recalculate(postId: number): Promise<number> {
    const counts = await this.engageRepo
      .createQueryBuilder('e')
      .select('e.type', 'type')
      .addSelect('COUNT(*)', 'count')
      .where('e.postId = :postId', { postId })
      .groupBy('e.type')
      .getRawMany();

    let cvs = 0;
    const updateData: any = {
      saveCount: 0,
      likeCount: 0,
      repostCount: 0,
      commentCount: 0,
      shareCount: 0,
      purchaseCount: 0,
      shipmentCount: 0,
      viewCount: 0,
    };

    for (const row of counts) {
      const type = row.type as EngagementType;
      const count = Number(row.count);
      const weight = CVS_WEIGHTS[type] || 0;
      cvs += count * weight;

      const fieldMap: Record<EngagementType, string> = {
        [EngagementType.SAVE]: 'saveCount',
        [EngagementType.LIKE]: 'likeCount',
        [EngagementType.REPOST]: 'repostCount',
        [EngagementType.COMMENT]: 'commentCount',
        [EngagementType.SHARE]: 'shareCount',
        [EngagementType.VIEW]: 'viewCount',
        [EngagementType.PURCHASE]: 'purchaseCount',
        [EngagementType.SHIPMENT]: 'shipmentCount',
      };
      if (fieldMap[type]) updateData[fieldMap[type]] = count;
    }

    updateData.cvsScore = Math.round(cvs * 10) / 10;
    await this.feedRepo.update(postId, updateData);
    return updateData.cvsScore;
  }

  // ── Get user's saved post IDs (real posts + virtual entities) ────────────
  async getSavedPostIds(userId: number): Promise<(number | string)[]> {
    return this.engagedPostIds(userId, EngagementType.SAVE);
  }

  /** Phase F: the posts this person has reposted. */
  async getRepostedPostIds(userId: number): Promise<(number | string)[]> {
    return this.engagedPostIds(userId, EngagementType.REPOST);
  }

  /** Phase C: the posts this person has hearted (same id shape as saved ids). */
  async getLikedPostIds(userId: number): Promise<(number | string)[]> {
    return this.engagedPostIds(userId, EngagementType.LIKE);
  }

  private async engagedPostIds(userId: number, type: EngagementType): Promise<(number | string)[]> {
    const rows = await this.engageRepo.find({
      where: { userId, type },
    });
    const prefixMap: Record<string, string> = {
      classified: 'cls',
      product: 'prd',
      service: 'svc',
    };
    return rows
      .map((r) => {
        if (r.postId) return r.postId;
        if (r.entityType && r.entityId) {
          const prefix = prefixMap[r.entityType] || r.entityType;
          return `${prefix}-${r.entityId}`;
        }
        return null;
      })
      .filter((v): v is number | string => v !== null);
  }

  // ── Everything a user has saved, with full display data, one unified list ──
  async getMySavedItems(userId: number): Promise<any[]> {
    const rows = await this.engageRepo.find({
      where: { userId, type: EngagementType.SAVE },
      order: { createdAt: 'DESC' },
    });
    if (!rows.length) return [];

    const postIds: number[] = [];
    const byType: Record<string, number[]> = {
      classified: [],
      product: [],
      service: [],
      route: [],
    };
    const savedAtByKey = new Map<string, Date>();

    rows.forEach((r) => {
      if (r.postId) {
        postIds.push(r.postId);
        savedAtByKey.set(`post-${r.postId}`, r.createdAt);
      } else if (r.entityType && r.entityId && byType[r.entityType]) {
        byType[r.entityType].push(r.entityId);
        savedAtByKey.set(`${r.entityType}-${r.entityId}`, r.createdAt);
      }
    });

    const [posts, classifieds, products, services, routes] = await Promise.all([
      postIds.length
        ? this.feedRepo
            .createQueryBuilder('f')
            .leftJoin('f.business', 'b')
            .addSelect(['b.id', 'b.name', 'b.storeName', 'b.logo'])
            .where('f.id IN (:...ids)', { ids: postIds })
            .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
            .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
            .getMany()
        : [],
      byType.classified.length
        ? this.classifiedRepo
            .createQueryBuilder('c')
            .leftJoin('c.seller', 's')
            .addSelect(['s.id', 's.name', 's.storeName', 's.logo'])
            .where('c.id IN (:...ids)', { ids: byType.classified })
            .getMany()
        : [],
      byType.product.length
        ? this.productRepo
            .createQueryBuilder('p')
            .leftJoin('p.seller', 's')
            .addSelect(['s.id', 's.name', 's.storeName', 's.logo'])
            .where('p.id IN (:...ids)', { ids: byType.product })
            .getMany()
        : [],
      byType.service.length
        ? this.serviceAdRepo2
            .createQueryBuilder('a')
            .leftJoin('a.provider', 'u')
            .addSelect(['u.id', 'u.name', 'u.storeName', 'u.logo'])
            .where('a.id IN (:...ids)', { ids: byType.service }).andWhere(PUBLIC_SERVICE_AD('a'))
            .getMany()
        : [],
      byType.route.length
        ? this.routeRepo.find({ where: { id: In(byType.route) }, relations: { provider: true } })
        : [],
    ]);

    const items: any[] = [];

    posts.forEach((p: any) =>
      items.push({
        type: 'moment',
        id: p.id,
        title: p.title,
        image: p.imageUrl || null,
        price: null,
        business: p.business
          ? {
              id: p.business.id,
              name: p.business.storeName || p.business.name,
              logo: p.business.logo,
            }
          : null,
        savedAt: savedAtByKey.get(`post-${p.id}`),
        linkedEntityType: p.linkedEntityType,
        linkedEntityId: p.linkedEntityId,
      }),
    );

    classifieds.forEach((c: any) =>
      items.push({
        type: 'classified',
        id: c.id,
        title: c.title,
        image: c.images?.[0] || null,
        price: c.flashSalePrice || c.price || null,
        business: c.seller
          ? {
              id: c.seller.id,
              name: c.seller.storeName || c.seller.name,
              logo: c.seller.logo,
            }
          : null,
        savedAt: savedAtByKey.get(`classified-${c.id}`),
      }),
    );

    products.forEach((p: any) =>
      items.push({
        type: 'product',
        id: p.id,
        title: p.name,
        image: p.images?.[0] || null,
        price: p.displayPrice || p.basePrice || null,
        business: p.seller
          ? {
              id: p.seller.id,
              name: p.seller.storeName || p.seller.name,
              logo: p.seller.logo,
            }
          : null,
        savedAt: savedAtByKey.get(`product-${p.id}`),
      }),
    );

    services.forEach((s: any) =>
      items.push({
        type: 'service',
        id: s.id,
        title: s.title,
        image: s.images?.[0] || null,
        price: s.price || null,
        business: s.provider
          ? {
              id: s.provider.id,
              name: s.provider.storeName || s.provider.name,
              logo: s.provider.logo,
            }
          : null,
        savedAt: savedAtByKey.get(`service-${s.id}`),
      }),
    );

    routes.forEach((r: any) => {
      const title =
        r.routeType === 'intercity' && r.originCity && r.destinationCity
          ? `${r.originCity} \u2192 ${r.destinationCity}`
          : r.routeType === 'local_loop' && r.loopStops?.length
            ? r.loopStops.join(' \u2192 ')
            : r.coverageWards?.length
              ? `${r.coverageCity || ''} \u2014 ${r.coverageWards.slice(0, 3).join(', ')}`
              : 'Route';
      items.push({
        type: 'route',
        id: r.id,
        title,
        image: null,
        price: null,
        business: r.provider
          ? {
              id: r.provider.userId,
              name: r.provider.name,
              logo: r.provider.logoUrl,
            }
          : null,
        savedAt: savedAtByKey.get(`route-${r.id}`),
      });
    });

    return items.sort(
      (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime(),
    );
  }

  // ── Set of sellerIds the given user follows ───────────────────────────────
  private async getFollowedSellerIds(
    userId?: number | null,
  ): Promise<Set<number>> {
    if (!userId) return new Set();
    const ids = await this.commerceProfiles
      .getFollowedSellerIds(userId)
      .catch(() => []);
    return new Set(ids);
  }

  /**
   * Owner 2026-11-02 ("classified moments keep showing each time even you have already seen
   * them"): of the listings read, the ones this person has not seen come first, newest first;
   * the seen ones fill the rest. Seen = a view of the listing itself, or of a post linked to it.
   * Marks the seen ones in `seenRecords` for the final order. No viewer: unchanged order.
   */
  private async freshFirst<T extends { id: number }>(
    userId: number | null | undefined,
    entityType: 'classified' | 'product' | 'service',
    seenRecords: WeakSet<object>,
    list: T[],
    count: number,
  ): Promise<T[]> {
    if (!userId || !list.length) return list.slice(0, count);
    const ids = list.map((x) => x.id);
    const rows: Array<{ id: number }> = await this.engageRepo.query(
      `SELECT DISTINCT COALESCE(pe."entityId", lf."linkedEntityId") AS id
         FROM public.post_engagement pe
         LEFT JOIN public.business_feed_item lf ON lf.id = pe."postId"
        WHERE pe."userId" = $1 AND pe.type = 'view'
          AND ((pe."entityType" = $2 AND pe."entityId" = ANY($3))
            OR (lf."linkedEntityType" = $2 AND lf."linkedEntityId" = ANY($3)))`,
      [userId, entityType, ids],
    ).catch(() => []);
    const seen = new Set(rows.map((r) => Number(r.id)));
    const picked = [...list.filter((x) => !seen.has(x.id)), ...list.filter((x) => seen.has(x.id))].slice(0, count);
    picked.forEach((x) => { if (seen.has(x.id)) seenRecords.add(x as unknown as object); });
    return picked;
  }

  // ── Real save/comment counts for a batch of virtual entities ─────────────
  private async getEntityCounts(
    entityType: string,
    entityIds: number[],
  ): Promise<Map<number, { saves: number; likes: number; comments: number }>> {
    const map = new Map<number, { saves: number; likes: number; comments: number }>();
    entityIds.forEach((id) => map.set(id, { saves: 0, likes: 0, comments: 0 }));
    if (!entityIds.length) return map;

    const [saveRows, commentRows, likeRows] = await Promise.all([
      this.engageRepo
        .createQueryBuilder('e')
        .select('e.entityId', 'entityId')
        .addSelect('COUNT(*)', 'count')
        .where('e.entityType = :entityType', { entityType })
        .andWhere('e.entityId IN (:...ids)', { ids: entityIds })
        .andWhere('e.type = :type', { type: EngagementType.SAVE })
        .groupBy('e.entityId')
        .getRawMany()
        .catch(() => []),
      this.commentRepo
        .createQueryBuilder('c')
        .select('c.entityId', 'entityId')
        .addSelect('COUNT(*)', 'count')
        .where('c.entityType = :entityType', { entityType })
        .andWhere('c.entityId IN (:...ids)', { ids: entityIds })
        .andWhere('c.isDeleted = false')
        .groupBy('c.entityId')
        .getRawMany()
        .catch(() => []),
      this.engageRepo
        .createQueryBuilder('e')
        .select('e.entityId', 'entityId')
        .addSelect('COUNT(*)', 'count')
        .where('e.entityType = :entityType', { entityType })
        .andWhere('e.entityId IN (:...ids)', { ids: entityIds })
        .andWhere('e.type = :type', { type: EngagementType.LIKE })
        .groupBy('e.entityId')
        .getRawMany()
        .catch(() => []),
    ]);

    saveRows.forEach((r: any) => {
      const e = map.get(Number(r.entityId));
      if (e) e.saves = Number(r.count);
    });
    likeRows.forEach((r: any) => {
      const e = map.get(Number(r.entityId));
      if (e) e.likes = Number(r.count);
    });
    commentRows.forEach((r: any) => {
      const e = map.get(Number(r.entityId));
      if (e) e.comments = Number(r.count);
    });
    return map;
  }

  // ── Trending feed (CVS-ranked, with cold-start fallbacks) ─────────────────
  async getTrending(
    limit = 10,
    userId?: number | null,
  ): Promise<{
    topPurchased: any[];
    fastestGrowing: any[];
    topBusinesses: any[];
    topServices: any[];
    topRoutes: any[];
    topProducts: any[];
    topClassifieds: any[];
  }> {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const since6h = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const followedSellerIds = await this.getFollowedSellerIds(userId);

    const base = this.feedRepo
      .createQueryBuilder('f')
      .leftJoin('f.business', 'b')
      .addSelect([
        'b.id',
        'b.name',
        'b.storeName',
        'b.logo',
        'b.businessLocation',
        'b.reputationScore',
        'b.followersCount',
        'b.isVerified',
        'b.isOfficialStore',
        'b.storeWhatsApp',
        'b.phone',
        'b.role',
      ])
      .where('f.isActive = true')
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
      // Owner 2026-11-02: one post stayed on top of Home for ever. Only recent posts trend,
      // and a post this person has already seen leaves their trending bar, as in the feed.
      .andWhere(`f.createdAt > NOW() - INTERVAL '14 days'`)
      .andWhere('f."autoListing" = false');
    if (userId) {
      base.andWhere(
        `NOT EXISTS (SELECT 1 FROM post_engagement tv WHERE tv."postId" = f.id AND tv."userId" = :trendViewer AND tv.type = 'view')`,
        { trendViewer: userId },
      );
    }

    let [topPurchased, fastestGrowing, topBusinesses, topServices, topRoutes] =
      (await Promise.all([
        // Most purchased today
        base
          .clone()
          .andWhere('f.createdAt > :since', { since: since24h })
          .orderBy('f.purchaseCount', 'DESC')
          .addOrderBy('f.cvsScore', 'DESC')
          .take(limit)
          .getMany(),

        // Fastest growing CVS (last 6 hours)
        base
          .clone()
          .andWhere('f.createdAt > :since', { since: since6h })
          .orderBy('f.cvsScore', 'DESC')
          .take(limit)
          .getMany(),

        // Top businesses by saves + comments
        base
          .clone()
          .andWhere("f.type = 'new_product' OR f.type = 'announcement'")
          .orderBy('f.saveCount', 'DESC')
          .addOrderBy('f.commentCount', 'DESC')
          .addOrderBy('b.followersCount', 'DESC')
          .take(limit)
          .getMany(),

        // Top services
        base
          .clone()
          .andWhere("f.type = 'new_service'")
          .orderBy('f.cvsScore', 'DESC')
          .take(limit)
          .getMany(),

        // Most requested shipment routes
        base
          .clone()
          .andWhere("f.type = 'delivery_info'")
          .orderBy('f.shipmentCount', 'DESC')
          .take(limit)
          .getMany(),
      ])) as any[];

    // ── Cold-start fallbacks: no BusinessFeedItem rows exist yet ─────────────
    if (!topBusinesses.length) {
      // Was restricted to role IN ('seller','admin','manager') AND a
      // non-empty storeName — broke for multi-role accounts (role only
      // ever holds one value) and for anyone who applied through the
      // normal seller flow, who only gets businessName on SellerProfile,
      // never User.storeName. Widened to also match an approved
      // SellerProfile; storeName requirement dropped since the mapping
      // below already falls back to u.name.
      const sellers = await this.userRepo
        .createQueryBuilder('u')
        .where(
          `(u.role IN ('seller','admin','manager') OR EXISTS (SELECT 1 FROM seller_profile sp WHERE sp."userId" = u.id AND sp.status = 'approved'))`,
        )
        .orderBy('u.followersCount', 'DESC')
        .addOrderBy('u.reputationScore', 'DESC')
        .take(limit)
        .getMany();

      topBusinesses = sellers.map((u) => ({
        id: `biz-${u.id}`,
        businessId: u.id,
        title: u.storeName || u.name,
        cvsScore: 0,
        business: {
          id: u.id,
          storeName: u.storeName,
          name: u.name,
          logo: u.logo,
          businessLocation: u.businessLocation,
          reputationScore: (u as any).reputationScore || 0,
          isFollowing: followedSellerIds.has(u.id),
        },
      }));
    }

    if (!topServices.length) {
      const svcs = await this.serviceAdRepo2
        .createQueryBuilder('s')
        .leftJoinAndSelect('s.provider', 'u')
        .where("s.status = 'active'").andWhere(PUBLIC_SERVICE_AD('s'))
        .orderBy('s.rating', 'DESC')
        .take(limit)
        .getMany();

      topServices = svcs.map((s) => ({
        id: `svc-${s.id}`,
        businessId: s.provider?.id,
        title: s.title,
        entityType: 'service',
        entityId: s.id,
        imageUrl: s.images?.[0] || null,
        price: s.price || null,
        cvsScore: 0,
        business: {
          id: s.provider?.id,
          storeName: s.provider?.storeName,
          name: s.provider?.name,
          logo: s.provider?.logo,
          isFollowing: s.provider?.id
            ? followedSellerIds.has(s.provider.id)
            : false,
        },
      }));
    }

    // topRoutes has no non-fallback source at all — it was only ever
    // populated from real BusinessFeedItem posts of type 'delivery_info',
    // which providers essentially never publish (their route data lives on
    // TransportRoute directly, not as feed posts) — so this rail was
    // always empty in practice. Same query/shape as getFilteredFeed()'s
    // 'transport' fallback above.
    if (!topRoutes.length) {
      const routes = await this.routeRepo
        .createQueryBuilder('r')
        .leftJoinAndSelect('r.provider', 'p')
        .where('r.isActive = true')
        .andWhere('p.status IN (:...statuses)', {
          statuses: [ProviderStatus.VERIFIED, ProviderStatus.ACTIVE],
        })
        .orderBy('r.createdAt', 'DESC')
        .take(limit)
        .getMany();

      topRoutes = routes.map((r) => {
        const routeLabel =
          r.routeType === 'intercity' && r.originCity && r.destinationCity
            ? `${r.originCity} → ${r.destinationCity}`
            : r.routeType === 'local_loop' && r.loopStops?.length
              ? r.loopStops.join(' → ')
              : r.coverageCity || r.coverageWards?.join(', ') || '';
        return {
          id: `rte-${r.id}`,
          businessId: r.provider?.userId,
          title: `${r.provider?.name || 'Transport'} — ${routeLabel}`,
          entityType: 'route',
          entityId: r.id,
          imageUrl: r.provider?.logoUrl || null,
          price: r.pricePerKg || null,
          cvsScore: 0,
          business: {
            id: r.provider?.userId,
            storeName: r.provider?.name,
            name: r.provider?.name,
            logo: r.provider?.logoUrl,
            isFollowing: r.provider?.userId
              ? followedSellerIds.has(r.provider.userId)
              : false,
          },
          provider: { id: r.provider?.id, name: r.provider?.name, logoUrl: r.provider?.logoUrl || null },
          routeLabel,
        };
      });
    }

    if (!topPurchased.length) {
      const products = await this.productRepo
        .createQueryBuilder('p')
        .leftJoinAndSelect('p.seller', 's')
        .where('p."isActive" = true')
        .andWhere('p."isAvailable" = true')
        .andWhere('p.stock > 0')
        .orderBy('p.createdAt', 'DESC')
        .take(limit)
        .getMany();

      topPurchased = products.map((p) => ({
        id: `prd-${p.id}`,
        businessId: p.seller?.id,
        title: p.name,
        entityType: 'product',
        entityId: p.id,
        imageUrl: p.images?.[0] || null,
        price: p.displayPrice || p.basePrice || null,
        cvsScore: 0,
        business: {
          id: p.seller?.id,
          storeName: p.seller?.storeName,
          name: p.seller?.name,
          logo: p.seller?.logo,
          isFollowing: p.seller?.id
            ? followedSellerIds.has(p.seller.id)
            : false,
        },
      }));
    }

    if (!fastestGrowing.length) {
      const recentClassifieds = await this.classifiedRepo
        .createQueryBuilder('c')
        .leftJoinAndSelect('c.seller', 's')
        .where("c.status = 'active'")
        .orderBy('c.createdAt', 'DESC')
        .take(limit)
        .getMany();

      fastestGrowing = recentClassifieds.map((c) => ({
        id: `cls-${c.id}`,
        businessId: c.seller?.id,
        title: c.title,
        entityType: 'classified',
        entityId: c.id,
        imageUrl: c.images?.[0] || null,
        price: c.flashSalePrice || c.price || null,
        cvsScore: 0,
        business: {
          id: c.seller?.id,
          storeName: c.seller?.storeName,
          name: c.seller?.name,
          logo: c.seller?.logo,
          isFollowing: c.seller?.id
            ? followedSellerIds.has(c.seller.id)
            : false,
        },
      }));
    }

    // ── Dedicated Products / Classifieds rails ────────────────────────────
    // Queried directly (not derived from feed posts) so these are always
    // type-pure — topPurchased/fastestGrowing above can mix types once
    // real feed activity exists, which isn't safe for a "Products only"
    // or "Classifieds only" scrolling rail.
    const [rawProducts, rawClassifieds] = await Promise.all([
      this.productRepo
        .createQueryBuilder('p')
        .leftJoinAndSelect('p.seller', 's')
        .where('p."isActive" = true')
        .andWhere('p."isAvailable" = true')
        .andWhere('p.stock > 0')
        .orderBy('p.createdAt', 'DESC')
        .take(limit)
        .getMany(),
      this.classifiedRepo
        .createQueryBuilder('c')
        .leftJoinAndSelect('c.seller', 's')
        .where("c.status = 'active'")
        .orderBy('c.createdAt', 'DESC')
        .take(limit)
        .getMany(),
    ]);

    const topProducts = rawProducts.map((p) => ({
      id: `prd-${p.id}`,
      businessId: p.seller?.id,
      title: p.name,
      entityType: 'product',
      entityId: p.id,
      imageUrl: p.images?.[0] || null,
      price: p.displayPrice || p.basePrice || null,
      business: {
        id: p.seller?.id,
        storeName: p.seller?.storeName,
        name: p.seller?.name,
        logo: p.seller?.logo,
      },
    }));

    const topClassifieds = rawClassifieds.map((c) => ({
      id: `cls-${c.id}`,
      businessId: c.seller?.id,
      title: c.title,
      entityType: 'classified',
      entityId: c.id,
      imageUrl: c.images?.[0] || null,
      price: c.flashSalePrice || c.price || null,
      business: {
        id: c.seller?.id,
        storeName: c.seller?.storeName,
        name: c.seller?.name,
        logo: c.seller?.logo,
      },
    }));

    // Every rail's `business` sub-object carries a raw account id, never a
    // commerceProfileId — the exact reason clicking a business card from
    // HomeFeed navigated to the account's PERSONAL profile instead of the
    // business one actually shown on the card (CommerceProfile.js defaults
    // a bare id to the personal profile). One batch resolution covers
    // every rail at once instead of threading it through each branch above.
    const allBusinessIds = [
      ...topPurchased,
      ...fastestGrowing,
      ...topBusinesses,
      ...topServices,
      ...topProducts,
      ...topClassifieds,
    ]
      .map((item: any) => item.business?.id)
      .filter((id): id is number => !!id);
    const businessProfileByOwnerId = await this.commerceProfiles
      .findMapForOwnersByType([...new Set(allBusinessIds)], CommerceProfileType.BUSINESS)
      .catch(() => new Map());
    // Official KenteXa stores among them (one query), for the verified tick.
    const officialOwners = new Set<number>(
      allBusinessIds.length
        ? ((await this.feedRepo.manager
            .query(`SELECT id FROM public."user" WHERE id = ANY($1) AND "isOfficialStore" = true`, [[...new Set(allBusinessIds)]])
            .catch(() => [])) as any[]).map((r) => Number(r.id))
        : [],
    );
    for (const item of [
      ...topPurchased,
      ...fastestGrowing,
      ...topBusinesses,
      ...topServices,
      ...topProducts,
      ...topClassifieds,
    ] as any[]) {
      if (item.business?.id) {
        const bp = businessProfileByOwnerId.get(item.business.id);
        item.business.commerceProfileId = bp?.id || null;
        item.business.isVerified = identityVerified(bp || null, officialOwners.has(Number(item.business.id)));
      }
    }

    return {
      topPurchased,
      fastestGrowing,
      topBusinesses,
      topServices,
      topRoutes,
      topProducts,
      topClassifieds,
    };
  }

  // ── Gravity-decayed score — a post's rank fades smoothly with age instead
  // of camping at the top forever once it accumulates engagement. HN-style:
  // score / (ageHours + 2)^1.5.
  /**
   * Social Home ranking (owner 2026-11-02): conversation counts most. Comments 4, reposts 3,
   * likes and shares 2, saves and purchases 1; a question, discussion or poll gets a lift.
   * The +1 lets a new post with no activity yet still be seen (newest first among equals).
   */
  private talkDecayExpr(alias = 'f'): string {
    const talk = `(${alias}."commentCount" * 4 + ${alias}."repostCount" * 3 + ${alias}."likeCount" * 2 + ${alias}."shareCount" * 2`
      + ` + ${alias}."saveCount" + ${alias}."purchaseCount" + 1)`;
    const format = `(CASE WHEN ${alias}.intent::text IN ('question', 'discussion', 'poll') THEN 1.2 ELSE 1 END)`;
    return `${talk} * ${format} / POWER(EXTRACT(EPOCH FROM (NOW() - ${alias}."createdAt"))/3600.0 + 2, 1.5)`;
  }

  /**
   * Social Home: conversations still going on in the last 7 days (questions, discussions,
   * polls), the person's followed topics first, then the ones with the latest comments.
   * Same visibility, hidden-profile and mute rules as the feed. At most 8.
   */
  private async liveConversations(userId: number | null | undefined, followedSellerIds: Set<number>, savedIds: (number | string)[]): Promise<any[]> {
    const topics = userId ? await this.followedTopicKeys(userId) : [];
    const qb = this.feedRepo.createQueryBuilder('f')
      .leftJoin('f.business', 'b')
      .addSelect(['b.id', 'b.name', 'b.storeName', 'b.logo', 'b.businessLocation', 'b.reputationScore',
        'b.followersCount', 'b.isVerified', 'b.isOfficialStore', 'b.storeWhatsApp', 'b.phone', 'b.role'])
      .where('f.isActive = true')
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f'))
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 })
      .andWhere(NOT_MUTED_BY_VIEWER('f'))
      .andWhere('f."autoListing" = false')
      .andWhere(`f.intent::text IN ('question', 'discussion', 'poll')`)
      .andWhere(`f."createdAt" > NOW() - INTERVAL '7 days'`)
      .addSelect(topics.length ? `CASE WHEN f.topic = ANY(:convTopics) THEN 1 ELSE 0 END` : '0', 'in_topic')
      .addSelect(`(SELECT MAX(pc."createdAt") FROM public.post_comment pc WHERE pc."postId" = f.id)`, 'last_reply')
      .orderBy('in_topic', 'DESC')
      .addOrderBy('last_reply', 'DESC', 'NULLS LAST')
      .addOrderBy('f.createdAt', 'DESC')
      .take(8);
    if (topics.length) qb.setParameter('convTopics', topics);
    const rows = await qb.getMany().catch(() => []);
    return rows.length ? this.presentRealItems(rows, followedSellerIds, savedIds) : [];
  }

  /** The topics this person follows (empty when none, or when topics are not set up yet). */
  private async followedTopicKeys(userId: number): Promise<string[]> {
    const rows = await this.feedRepo.query(
      `SELECT "topicKey" FROM public.user_topic_follow WHERE "userId" = $1`, [userId]).catch(() => []);
    return (rows || []).map((r: any) => String(r.topicKey));
  }

  private cvsDecayExpr(alias = 'f'): string {
    return `${alias}."cvsScore" / POWER(EXTRACT(EPOCH FROM (NOW() - ${alias}."createdAt"))/3600.0 + 2, 1.5)`;
  }

  // ── Get feed by filter with CVS ranking ──────────────────────────────────
  async getFilteredFeed(params: {
    filter: string;
    userId?: number;
    city?: string;
    page?: number;
    limit?: number;
    topic?: string | null;
    communityIds?: number[];
  }): Promise<{ items: any[]; total: number }> {
    const { filter = 'for_you', userId, city, page = 1, limit = 15, topic, communityIds } = params;
    const offset = (page - 1) * limit;
    const followedSellerIds = await this.getFollowedSellerIds(userId);

    const qb = this.feedRepo
      .createQueryBuilder('f')
      .leftJoin('f.business', 'b')
      .addSelect([
        'b.id',
        'b.name',
        'b.storeName',
        'b.logo',
        'b.businessLocation',
        'b.reputationScore',
        'b.followersCount',
        'b.isVerified',
        'b.isOfficialStore',
        'b.storeWhatsApp',
        'b.phone',
        'b.role',
      ])
      .where('f.isActive = true')
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
      .andWhere(NOT_MUTED_BY_VIEWER('f')) // phase F: identities this viewer muted
      // Social Home (owner 2026-11-02): listings that posted themselves stay on profiles and in
      // search; Home's feeds are for what people say.
      .andWhere('f."autoListing" = false')
      .andWhere('(f.expiresAt IS NULL OR f.expiresAt > NOW())');
    if (topic) qb.andWhere('f.topic = :feedTopic', { feedTopic: topic });

    // Once a user has genuinely viewed a post, it drops out of the
    // algorithmic feed for good — that's what actually fixes "one engaged
    // post stays at top forever" instead of just decaying its score.
    // 'following' stays exempt: it's a chronological timeline of people you
    // chose to follow, not a discovery surface that needs to rotate.
    // A chosen topic (owner 2026-11-16: "Biashara showed no posts while posts are tagged") is a
    // place to look, like a tag page: it shows all its posts, seen or not.
    // Owner 2026-11-16: a post seen in the last 30 minutes stays, so reading the list again in the
    // same visit (coming back from WhatsApp, a refresh) never swaps what is on screen for older posts.
    // Owner 2026-11-16 (again: "new posts show, then old posts"): in For You a seen post is no
    // longer removed (in a young network that left only old posts); it is ranked lower instead, so
    // what the person has not seen comes first and fresh posts are never replaced by days-old ones.
    // The other tabs keep leaving out what was seen before this visit.
    const SEEN_BEFORE = `EXISTS (SELECT 1 FROM post_engagement pe WHERE pe."postId" = f.id AND pe."userId" = :uid AND pe.type = 'view' AND pe."createdAt" < NOW() - INTERVAL '30 minutes')`;
    const forYouTab = !['communities', 'following', 'nearby', 'products', 'services', 'transport', 'businesses', 'trending'].includes(filter);
    if (userId && filter !== 'following' && !topic && !forYouTab) {
      qb.andWhere(`NOT ${SEEN_BEFORE}`, { uid: userId });
    }

    let reposterUserIds: number[] = [];
    switch (filter) {
      case 'following': {
        if (!userId) {
          return { items: [], total: 0 };
        }
        // Phase A (owner 2026-11-01): follows are by identity. Following someone's business
        // shows that business's posts, not the owner's personal ones; following a personal
        // profile shows that profile only. A legacy account follow (no profile follow of a
        // business yet) still shows that account's business posts.
        const { businessScopedIds, profileScopedIds } = await this.commerceProfiles
          .getFollowedProfiles(userId)
          .catch(() => ({ businessScopedIds: [] as number[], profileScopedIds: [] as number[] }));
        if (businessScopedIds.length === 0 && profileScopedIds.length === 0) {
          return { items: [], total: 0 };
        }
        // Phase F (owner approved 2026-11-02): a repost is the person's own act, so it reaches
        // the followers of that person's personal profile (never of their business).
        reposterUserIds = await this.personalOwnersOf(profileScopedIds);
        qb.andWhere(new Brackets((sub) => {
          if (businessScopedIds.length > 0) {
            sub.orWhere(`(f."businessId" IN (:...followBusinessIds) AND (f."commerceProfileId" IS NULL OR EXISTS (SELECT 1 FROM public.commerce_profile fp WHERE fp.id = f."commerceProfileId" AND fp.type = 'business')))`,
              { followBusinessIds: businessScopedIds });
          }
          if (profileScopedIds.length > 0) {
            sub.orWhere('f."commerceProfileId" IN (:...followProfileIds)', { followProfileIds: profileScopedIds });
          }
          if (reposterUserIds.length > 0) {
            sub.orWhere(`(f.visibility = 'public' AND EXISTS (SELECT 1 FROM post_engagement rp WHERE rp."postId" = f.id AND rp.type = 'repost' AND rp."userId" IN (:...reposterUserIds)))`,
              { reposterUserIds });
          }
        }));
        qb.orderBy('f.createdAt', 'DESC');
        break;
      }
      // following fallback is handled after getManyAndCount below

      // Social Home part 3: the Jumuiya tab: newest posts of the communities this person is in.
      case 'communities': {
        if (!userId || !communityIds || !communityIds.length) return { items: [], total: 0 };
        qb.andWhere('f."communityId" IN (:...myCommunityIds)', { myCommunityIds: communityIds });
        qb.orderBy('f.createdAt', 'DESC');
        break;
      }

      case 'nearby':
        if (city) {
          qb.andWhere('LOWER(b."businessLocation") LIKE LOWER(:city)', {
            city: `%${city.split(',')[0].trim()}%`,
          });
        }
        qb.addSelect(this.cvsDecayExpr(), 'decay_score')
          .orderBy('decay_score', 'DESC')
          .addOrderBy('f.createdAt', 'DESC');
        break;

      case 'products':
        qb.andWhere("f.type IN ('new_product','discount','restock')")
          .addSelect(this.cvsDecayExpr(), 'decay_score')
          .orderBy('decay_score', 'DESC')
          .addOrderBy('f.purchaseCount', 'DESC');
        break;

      case 'services':
        qb.andWhere("f.type = 'new_service'")
          .addSelect(this.cvsDecayExpr(), 'decay_score')
          .orderBy('decay_score', 'DESC');
        break;

      case 'transport':
        qb.andWhere("f.type = 'delivery_info'")
          .orderBy('f.shipmentCount', 'DESC')
          .addOrderBy('f.createdAt', 'DESC');
        break;

      case 'businesses':
        qb.andWhere("f.type IN ('announcement','new_service')")
          .addSelect(this.cvsDecayExpr(), 'decay_score')
          .orderBy('b.followersCount', 'DESC')
          .addOrderBy('decay_score', 'DESC');
        break;

      case 'trending':
        qb.addSelect(this.cvsDecayExpr(), 'decay_score')
          .orderBy('decay_score', 'DESC')
          .addOrderBy('f.purchaseCount', 'DESC')
          .addOrderBy('f.saveCount', 'DESC');
        break;

      default: {
        // for_you (Social Home, owner 2026-11-02): conversation first. A post rises with what
        // people do around it (talk score) and falls with age; followed topics, followed
        // accounts and the viewer's city lift it. Ranked and paginated entirely in SQL.
        const followedArr = [...followedSellerIds];
        const followBoost = followedArr.length
          ? `CASE WHEN f."businessId" = ANY(:followedIds) THEN 0.3 ELSE 0 END`
          : `0`;
        const followedTopics = userId ? await this.followedTopicKeys(userId) : [];
        const topicBoost = followedTopics.length
          ? `CASE WHEN f.topic = ANY(:followedTopics) THEN 0.5 ELSE 0 END`
          : `0`;
        const cityNeedle = city ? `%${city.split(',')[0].trim()}%` : null;
        // Seen before this visit: a third of its score (fresh unseen posts first, never removed).
        const seenFactor = userId && !topic ? `CASE WHEN ${SEEN_BEFORE} THEN 0.35 ELSE 1 END` : '1';
        if (userId && !topic) qb.setParameter('uid', userId);
        qb.addSelect(
          `(${this.talkDecayExpr()}) * (1 + CASE WHEN :cityNeedle::text IS NOT NULL AND b."businessLocation" ILIKE :cityNeedle THEN 0.15 ELSE 0 END) * (1 + ${followBoost}) * (1 + ${topicBoost}) * ${seenFactor}`,
          'rank_score',
        )
          .orderBy('rank_score', 'DESC')
          .addOrderBy('f.createdAt', 'DESC')
          .setParameter('cityNeedle', cityNeedle);
        if (followedArr.length) qb.setParameter('followedIds', followedArr);
        if (followedTopics.length) qb.setParameter('followedTopics', followedTopics);
        break;
      }
    }

    const isForYou = ![
      'communities',
      'following',
      'nearby',
      'products',
      'services',
      'transport',
      'businesses',
      'trending',
    ].includes(filter);

    let items: BusinessFeedItem[];
    let total: number;

    [items, total] = await qb.skip(offset).take(limit).getManyAndCount();

    // ── Explore mix — for_you only, early pages only: splice in a few
    // random qualifying posts so new/lower-engagement content and smaller
    // sellers can actually surface, instead of the ranked list always
    // winning outright. Bonus mix-in, not a separate paginated stream —
    // `total` stays the primary query's real count.
    if (isForYou && userId && page <= 3 && items.length > 0) {
      const EXPLORE_COUNT = 3;
      const primaryIds = items.map((i) => i.id);
      const exploreQb = this.feedRepo
        .createQueryBuilder('f')
        .leftJoin('f.business', 'b')
        .addSelect([
          'b.id',
          'b.name',
          'b.storeName',
          'b.logo',
          'b.businessLocation',
          'b.reputationScore',
          'b.followersCount',
          'b.isVerified',
          'b.isOfficialStore',
          'b.storeWhatsApp',
          'b.phone',
          'b.role',
        ])
        .where('f.isActive = true')
        .andWhere(NOT_FROM_HIDDEN_PROFILE('f')) // training offices etc. never in public feeds
        .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: userId || 0 }) // followers-only posts: author and followers only
        .andWhere(NOT_MUTED_BY_VIEWER('f')) // phase F: identities this viewer muted
        .andWhere('f."autoListing" = false') // Social Home: no self-posted listings
        .andWhere(topic ? 'f.topic = :feedTopic' : '1=1', topic ? { feedTopic: topic } : {})
        .andWhere('(f.expiresAt IS NULL OR f.expiresAt > NOW())')
        .andWhere(`f.createdAt > NOW() - INTERVAL '14 days'`)
        .andWhere(
          topic ? '1=1' : `NOT EXISTS (SELECT 1 FROM post_engagement pe WHERE pe."postId" = f.id AND pe."userId" = :uid AND pe.type = 'view')`,
          topic ? {} : { uid: userId },
        );
      if (primaryIds.length) {
        exploreQb.andWhere('f.id NOT IN (:...primaryIds)', { primaryIds });
      }
      // The same few for this person all day (was RANDOM() each time, so every reload of For You
      // put different posts at places 4, 9 and 13: what was on screen changed under the finger).
      const exploreSeed = `${userId}-${new Date().toISOString().slice(0, 10)}`;
      const explorePosts = await exploreQb
        .addSelect(`md5(f.id::text || :exploreSeed)`, 'rnd')
        .setParameter('exploreSeed', exploreSeed)
        .orderBy('rnd')
        .take(EXPLORE_COUNT)
        .getMany();

      if (explorePosts.length) {
        const spliceAt = [3, 8, 12].slice(0, explorePosts.length);
        spliceAt.forEach((pos, i) => {
          if (explorePosts[i] && pos < items.length) {
            items.splice(pos, 0, explorePosts[i]);
          }
        });
        items = items.slice(0, limit);
      }
    }

    const savedIds = userId ? await this.getSavedPostIds(userId) : [];

    // ── Fallback for 'following': show classifieds from followed sellers ────
    if (
      items.length === 0 &&
      page === 1 &&
      filter === 'following' &&
      userId &&
      followedSellerIds.size > 0
    ) {
      const followedClassifieds = await this.classifiedRepo
        .createQueryBuilder('c')
        .leftJoinAndSelect('c.seller', 's')
        .where("c.status = 'active'")
        .andWhere('c."sellerId" IN (:...followedIds)', {
          followedIds: [...followedSellerIds],
        })
        .orderBy('c.createdAt', 'DESC')
        .take(limit)
        .getMany();

      if (followedClassifieds.length > 0) {
        const counts = await this.getEntityCounts(
          'classified',
          followedClassifieds.map((c) => c.id),
        );
        // Same identity-resolution fix as the main virtualPosts fallback
        // below — a followed seller's classified posted under their
        // Personal profile must show that identity, not their account's
        // legacy business storeName.
        const followedIds2 = [
          ...new Set(
            followedClassifieds
              .map((c) => (c as any).commerceProfileId)
              .filter((id): id is number => !!id),
          ),
        ];
        const followedProfiles = followedIds2.length
          ? await this.commerceProfileRepo.find({ where: { id: In(followedIds2) } })
          : [];
        const followedProfileMap = new Map(followedProfiles.map((p) => [p.id, p]));
        const virtualPosts = followedClassifieds.map((c) => {
          const profile = (c as any).commerceProfileId
            ? followedProfileMap.get((c as any).commerceProfileId)
            : null;
          return {
            id: `cls-${c.id}`,
            entityType: 'classified',
            entityId: c.id,
            feedType: 'classified',
            type: 'new_product',
            title: c.title,
            body: c.description,
            imageUrl: c.images?.[0] || null,
            linkedEntityId: c.id,
            linkedEntityType: 'classified',
            price: c.flashSalePrice || c.price,
            isNegotiable: c.isNegotiable,
            isFlashSale: c.isFlashSale,
            location: c.location,
            createdAt: c.createdAt,
            cvsScore: 0,
            saveCount: counts.get(c.id)?.saves || 0,
            likeCount: counts.get(c.id)?.likes || 0,
            commentCount: counts.get(c.id)?.comments || 0,
            shareCount: 0,
            purchaseCount: 0,
            isSaved: savedIds.includes(`cls-${c.id}`),
            business: {
              id: c.seller?.id,
              name: profile?.displayName || c.seller?.name,
              storeName: profile?.displayName || c.seller?.storeName,
              logo: profile?.photoUrl || c.seller?.logo,
              businessLocation: c.seller?.businessLocation,
              storeWhatsApp: c.seller?.storeWhatsApp,
              phone: c.seller?.phone,
              reputationScore: (c.seller as any)?.reputationScore || 0,
              isVerified: identityVerified(profile, (c.seller as any)?.isOfficialStore),
              isFollowing: true,
            },
            data: c,
          };
        });
        return { items: virtualPosts, total: followedClassifieds.length };
      }
      return { items: [], total: 0 };
    }

    // ── Fallback: mix classifieds + products + services when no feed posts ────
    if (items.length === 0 && page === 1 && filter !== 'following' && filter !== 'communities' && !topic) {
      const virtualPosts: any[] = [];
      // Social Home (owner 2026-11-02): when there is nothing new, the conversations still
      // going on (questions, discussions, polls with recent replies) come before any listing.
      const conversations = await this.liveConversations(userId, followedSellerIds, savedIds);
      // Per request: the listings among these that this viewer has already seen.
      const seenRecords = new WeakSet<object>();

      // Helper to map seller to business shape — the caller passes the
      // ENTITY's own commerceProfileId (product/classified/service each
      // carry one) plus a batch-resolved profile map, and a matched
      // profile's displayName/photoUrl/isVerified win over the raw
      // account's fields. Without this, this fallback mix (used whenever
      // the real Moment feed has nothing new left to show — see the
      // seen-post exclusion above) showed every one of a multi-profile
      // account's listings under that account's single legacy
      // storeName, regardless of which profile actually created them —
      // e.g. Kened's Personal-profile listings still announcing
      // themselves as "Bishoo Intelligence Systems". Same fix already
      // applied to the real-Moment path below (getFilteredFeed's own
      // items.map()); this fallback branch predates that fix.
      const toBiz = (
        seller: any,
        commerceProfileId: number | null | undefined,
        profileMap: Map<number, any>,
      ) => {
        const profile = commerceProfileId
          ? profileMap.get(commerceProfileId)
          : null;
        return {
          id: seller?.id,
          name: profile?.displayName || seller?.name,
          storeName: profile?.displayName || seller?.storeName,
          logo: profile?.photoUrl || seller?.logo,
          businessLocation: seller?.businessLocation || seller?.sellerCity,
          storeWhatsApp: seller?.storeWhatsApp,
          phone: seller?.phone,
          reputationScore: seller?.reputationScore || 0,
          isVerified: identityVerified(profile, seller?.isOfficialStore),
          isFollowing: seller?.id ? followedSellerIds.has(seller.id) : false,
        };
      };
      const profilesFor = async (ids: Array<number | null | undefined>) => {
        const unique = [...new Set(ids.filter((id): id is number => !!id))];
        if (!unique.length) return new Map<number, any>();
        const profiles = await this.commerceProfileRepo.find({
          where: { id: In(unique) },
        });
        return new Map(profiles.map((p) => [p.id, p]));
      };

      // 1. Classifieds (ads — contact only, no buy now)
      if (filter !== 'services' && filter !== 'transport') {
        const clsQb = this.classifiedRepo
          .createQueryBuilder('c')
          .leftJoinAndSelect('c.seller', 's')
          .where("c.status = 'active'");
        if (filter === 'nearby' && city)
          clsQb.andWhere('LOWER(c.location) LIKE LOWER(:city)', {
            city: `%${city}%`,
          });
        // Owner 2026-11-02: listings already seen kept coming back at the top. More are read,
        // then the ones this person has not seen come first.
        const classifieds = await this.freshFirst(userId, 'classified', seenRecords, await clsQb
          .orderBy('c.createdAt', 'DESC')
          .take(24)
          .getMany(), 8);
        const clsCounts = await this.getEntityCounts(
          'classified',
          classifieds.map((c) => c.id),
        );
        const clsProfiles = await profilesFor(
          classifieds.map((c) => (c as any).commerceProfileId),
        );

        classifieds.forEach((c) =>
          virtualPosts.push({
            id: `cls-${c.id}`,
            entityType: 'classified',
            entityId: c.id,
            feedType: 'classified',
            type: 'new_product',
            title: c.title,
            body: c.description,
            imageUrl: c.images?.[0] || null,
            linkedEntityId: c.id,
            linkedEntityType: 'classified',
            price: c.flashSalePrice || c.price,
            isNegotiable: c.isNegotiable,
            isFlashSale: c.isFlashSale,
            createdAt: c.createdAt,
            cvsScore: 0,
            saveCount: clsCounts.get(c.id)?.saves || 0,
            likeCount: clsCounts.get(c.id)?.likes || 0,
            commentCount: clsCounts.get(c.id)?.comments || 0,
            shareCount: 0,
            purchaseCount: 0,
            isSaved: savedIds.includes(`cls-${c.id}`),
            location: c.location,
            business: toBiz(c.seller, (c as any).commerceProfileId, clsProfiles),
            data: c,
          }),
        );
      }

      // 2. Products (shop items — can buy online)
      if (filter !== 'services' && filter !== 'transport') {
        const products = await this.productRepo
          .createQueryBuilder('p')
          .leftJoinAndSelect('p.seller', 's')
          .where('p."isActive" = true')
          .andWhere('p."isAvailable" = true')
          .andWhere('p.stock > 0')
          .orderBy('p.createdAt', 'DESC')
          .take(18)
          .getMany()
          .then((list) => this.freshFirst(userId, 'product', seenRecords, list, 6));
        const prdCounts = await this.getEntityCounts(
          'product',
          products.map((p) => p.id),
        );
        const prdProfiles = await profilesFor(
          products.map((p) => (p as any).commerceProfileId),
        );

        products.forEach((p) =>
          virtualPosts.push({
            id: `prd-${p.id}`,
            entityType: 'product',
            entityId: p.id,
            feedType: 'product',
            type: 'new_product',
            title: p.name,
            body: p.description,
            imageUrl: p.images?.[0] || null,
            linkedEntityId: p.id,
            linkedEntityType: 'product',
            price: p.displayPrice || p.basePrice,
            canBuyOnline: true,
            createdAt: (p as any).createdAt,
            cvsScore: 0,
            saveCount: prdCounts.get(p.id)?.saves || 0,
            likeCount: prdCounts.get(p.id)?.likes || 0,
            commentCount: prdCounts.get(p.id)?.comments || 0,
            shareCount: 0,
            purchaseCount: 0,
            isSaved: savedIds.includes(`prd-${p.id}`),
            business: toBiz(p.seller, (p as any).commerceProfileId, prdProfiles),
            data: p,
          }),
        );
      }

      // 3. Services (book/contact — no buy now)
      if (filter !== 'products' && filter !== 'transport') {
        const services = await this.serviceAdRepo2
          .createQueryBuilder('s')
          .leftJoinAndSelect('s.provider', 'u')
          .where("s.status = 'active'").andWhere(PUBLIC_SERVICE_AD('s'))
          .orderBy('s.rating', 'DESC')
          .take(12)
          .getMany()
          .then((list) => this.freshFirst(userId, 'service', seenRecords, list, 4));
        const svcCounts = await this.getEntityCounts(
          'service',
          services.map((s) => s.id),
        );
        const svcProfiles = await profilesFor(
          services.map((s) => (s as any).commerceProfileId),
        );

        services.forEach((s) =>
          virtualPosts.push({
            id: `svc-${s.id}`,
            entityType: 'service',
            entityId: s.id,
            feedType: 'service',
            type: 'new_service',
            title: s.title,
            body: s.description,
            imageUrl: s.images?.[0] || null,
            linkedEntityId: s.id,
            linkedEntityType: 'service',
            price: s.price,
            priceType: s.priceType,
            createdAt: (s as any).createdAt,
            cvsScore: 0,
            saveCount: svcCounts.get(s.id)?.saves || 0,
            likeCount: svcCounts.get(s.id)?.likes || 0,
            commentCount: svcCounts.get(s.id)?.comments || 0,
            shareCount: 0,
            purchaseCount: 0,
            isSaved: savedIds.includes(`svc-${s.id}`),
            business: toBiz(s.provider, (s as any).commerceProfileId, svcProfiles),
            data: s,
          }),
        );
      }

      // 4. Transport (registered providers' routes — a real leg, not a
      // marketplace item). The 'transport' filter tab had nothing wired to
      // it at all: this fallback excluded products/services correctly but
      // never excluded classifieds (fixed above) and never added anything
      // of its own — so the tab showed leftover classifieds with no real
      // transport content underneath, and no way to discover a route
      // except asking the AI search directly. routeRepo was already
      // injected into this service for exactly this, just never used.
      if (filter !== 'products' && filter !== 'services') {
        // ACTIVE is the legacy status for already-onboarded Phase 2
        // API-integrated providers and is treated as equally
        // good-to-show everywhere else (TransportService's own
        // isVerified check) — matching only VERIFIED here excluded them.
        const routes = await this.routeRepo
          .createQueryBuilder('r')
          .leftJoinAndSelect('r.provider', 'p')
          .where('r.isActive = true')
          .andWhere('p.status IN (:...statuses)', {
            statuses: [ProviderStatus.VERIFIED, ProviderStatus.ACTIVE],
          })
          .orderBy('r.createdAt', 'DESC')
          .take(6)
          .getMany();

        // Today's published trip capacity, if the provider has posted one
        // for this route — "available space" is a per-day figure
        // (ProviderAvailability), not something the route definition
        // itself carries. Best-effort: a route with no trip published
        // today simply shows no slot count on its card, never a fake one.
        const today = new Date().toISOString().slice(0, 10);
        const routeIds = routes.map((r) => r.id);
        const availabilityByRouteId = new Map<
          number,
          { slotsAvailable: number; departureTime: string | null }
        >();
        if (routeIds.length) {
          const todaysAvailability = await this.availabilityRepo.find({
            where: { routeId: In(routeIds), date: today },
          });
          for (const a of todaysAvailability) {
            if (a.routeId == null) continue;
            availabilityByRouteId.set(a.routeId, {
              slotsAvailable: Math.max(0, a.totalSlots - a.usedSlots),
              departureTime: a.departureTime,
            });
          }
        }

        routes.forEach((r) => {
          const routeLabel =
            r.routeType === 'intercity' && r.originCity && r.destinationCity
              ? `${r.originCity} → ${r.destinationCity}`
              : r.routeType === 'local_loop' && r.loopStops?.length
                ? r.loopStops.join(' → ')
                : r.coverageCity || r.coverageWards?.join(', ') || '';
          const todaysTrip = availabilityByRouteId.get(r.id) || null;
          virtualPosts.push({
            id: `rte-${r.id}`,
            entityType: 'route',
            entityId: r.id,
            feedType: 'route',
            type: 'delivery_info',
            title: `${r.provider?.name || 'Transport'} — ${routeLabel}`,
            body: r.notes || null,
            imageUrl: r.provider?.logoUrl || null,
            linkedEntityId: r.id,
            linkedEntityType: 'route',
            price: r.pricePerKg || null,
            createdAt: (r as any).createdAt,
            cvsScore: 0,
            saveCount: 0,
            commentCount: 0,
            shareCount: 0,
            purchaseCount: 0,
            isSaved: savedIds.includes(`rte-${r.id}`),
            business: {
              id: r.provider?.userId,
              name: r.provider?.name,
              storeName: r.provider?.name,
              logo: r.provider?.logoUrl,
              reputationScore: 0,
              isVerified: true,
              isFollowing: false,
            },
            // Card-ready transport fields — kept flat (not just inside
            // `data`) so HomeFeed's transport card doesn't need to know
            // the raw TransportRoute/ProviderAvailability shape.
            transport: {
              vehicleType: r.provider?.type || null,
              routeType: r.routeType,
              routeLabel,
              originCity: r.originCity,
              destinationCity: r.destinationCity,
              coverageCity: r.coverageCity,
              pricePerKg: r.pricePerKg || null,
              fixedFee: r.fixedFee || null,
              slotsAvailable: todaysTrip?.slotsAvailable ?? null,
              departureTime: todaysTrip?.departureTime ?? null,
            },
            data: r,
          });
        });
      }

      // Newest first among what this person has not seen; what they have seen goes after,
      // in a different order each time, so the top never stays the same post.
      const isSeen = (v: any) => !!v.data && typeof v.data === 'object' && seenRecords.has(v.data);
      const fresh = virtualPosts.filter((v) => !isSeen(v))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const seen = shuffle(virtualPosts.filter(isSeen));
      virtualPosts.splice(0, virtualPosts.length, ...fresh, ...seen);

      const mixed = [...conversations, ...virtualPosts];
      return {
        items: mixed.slice(0, limit),
        total: mixed.length,
      };
    }

    const presented = await this.presentRealItems(items, followedSellerIds, savedIds);
    if (reposterUserIds.length) await this.attachRepostedBy(presented, reposterUserIds);
    return { items: presented, total };
  }

  /**
   * New profiles (owner approved 2026-11-02): what a profile's header says about its talk -
   * how many posts this viewer can see from it, and the topics it posts in most (last 90 days,
   * up to 3). Only real posts; listings that posted themselves are not counted.
   */
  async getProfileSummary(commerceProfileId: number, viewerId: number | null): Promise<{ postCount: number; topics: string[]; articleCount: number; readers: number }> {
    const base = () => this.feedRepo.createQueryBuilder('f')
      .where('f."commerceProfileId" = :pcid', { pcid: commerceProfileId })
      .andWhere('f.isActive = true')
      .andWhere('f."autoListing" = false')
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 });
    const [postCount, topicRows] = await Promise.all([
      base().getCount().catch(() => 0),
      base().select('f.topic', 'topic').addSelect('COUNT(*)', 'n')
        .andWhere('f.topic IS NOT NULL')
        .andWhere(`f."createdAt" > NOW() - INTERVAL '90 days'`)
        .groupBy('f.topic').orderBy('n', 'DESC').limit(3)
        .getRawMany().catch(() => [] as any[]),
    ]);
    // Personal brand page (owner 2026-11-18): how many Makala this profile has published and how
    // many readers they had, counted like every post's readers (signed-in once each + guests).
    const articles = await base().select('f.id', 'id').addSelect('f."viewCount"', 'views')
      .andWhere(`f.intent::text = 'article'`).getRawMany().catch(() => [] as any[]);
    let readers = articles.reduce((n: number, r: any) => n + (Number(r.views) || 0), 0);
    if (articles.length) {
      const guests = await (this.postViews?.guestCounts(articles.map((r: any) => Number(r.id))) ?? Promise.resolve(new Map<number, number>())).catch(() => new Map<number, number>());
      guests.forEach((v) => { readers += Number(v) || 0; });
    }
    return { postCount: Number(postCount) || 0, topics: topicRows.map((r: any) => String(r.topic)), articleCount: articles.length, readers };
  }

  /**
   * New profiles part 2 (owner approved 2026-11-02): "Majibu" - the replies this profile wrote on
   * posts, newest first. A reply made as this profile, or (for a personal profile) an older
   * reply by its owner that carries no profile. Only on posts the viewer may see.
   */
  async getProfileReplies(commerceProfileId: number, viewerId: number | null): Promise<any[]> {
    const [profile] = await this.feedRepo.query(
      `SELECT id, "ownerId", type::text AS type FROM public.commerce_profile WHERE id = $1`, [commerceProfileId]).catch(() => []);
    if (!profile) return [];
    const legacy = profile.type === 'personal';
    const rows = await this.feedRepo.createQueryBuilder('f')
      .innerJoin('post_comment', 'pc', 'pc."postId" = f.id')
      .select(['pc.id AS id', 'pc.body AS body', 'pc."createdAt" AS "createdAt"', 'f.id AS "postId"', 'f.title AS "postTitle"', 'f.body AS "postBody"'])
      .where('pc."isDeleted" = false')
      .andWhere(`pc.type::text <> 'ai_summary'`)
      .andWhere(legacy
        ? '(pc."commerceProfileId" = :rpid OR (pc."commerceProfileId" IS NULL AND pc."authorId" = :rowner))'
        : 'pc."commerceProfileId" = :rpid', { rpid: commerceProfileId, rowner: profile.ownerId })
      .andWhere('f.isActive = true')
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f'))
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 })
      .orderBy('pc."createdAt"', 'DESC')
      .limit(30)
      .getRawMany().catch(() => [] as any[]);
    const snippet = (t: unknown) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    return rows.map((r: any) => ({
      id: Number(r.id), body: r.body, createdAt: r.createdAt,
      post: { id: Number(r.postId), text: snippet(r.postBody || r.postTitle) },
    }));
  }

  /** Social Home part 3: a community's posts, newest first, under the feed's visibility rules. */
  async getCommunityPosts(communityId: number, viewerId: number | null, page = 1, kind: string | null = null): Promise<{ items: any[]; total: number }> {
    const limit = 15;
    const qb = this.feedRepo.createQueryBuilder('f')
      .leftJoin('f.business', 'b')
      .addSelect(['b.id', 'b.name', 'b.storeName', 'b.logo', 'b.businessLocation', 'b.reputationScore',
        'b.followersCount', 'b.isVerified', 'b.isOfficialStore', 'b.storeWhatsApp', 'b.phone', 'b.role'])
      .where('f."communityId" = :cid', { cid: communityId })
      .andWhere('f.isActive = true')
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f'))
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 })
      .andWhere(NOT_MUTED_BY_VIEWER('f'));
    if (kind) qb.andWhere('f.intent::text = :ckind', { ckind: kind });
    const [rows, total] = await qb.orderBy('f.createdAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    const [followed, savedIds] = await Promise.all([
      this.getFollowedSellerIds(viewerId),
      viewerId ? this.getSavedPostIds(viewerId) : Promise.resolve([]),
    ]);
    return { items: await this.presentRealItems(rows, followed, savedIds), total };
  }

  /**
   * Viral engine C (issue #381): what to read next at the end of a discussion, so one visit leads
   * to more. "Mijadala zaidi": up to 5 other discussions from the same community, then the same
   * topic, newest activity first, under the feed's visibility rules for this viewer. "Jumuiya
   * zinazofanana": up to 3 open communities on the same topic, largest first.
   */
  async getRelated(postId: number, viewerId: number | null): Promise<{ series?: any; discussions: any[]; communities: any[]; businesses: any[]; ads: any[]; products: any[]; services: any[] }> {
    await this.assertCanSeePost(postId, viewerId);
    // Series first: the next episode is what a reader on this post should take up next.
    const series = this.series
      ? await this.series.nextForPost(postId, viewerId).catch((err) => {
        this.logger.warn(`Related series lookup failed for post ${postId}: ${err?.message || err}`);
        return null;
      })
      : null;
    const [p] = await this.feedRepo.query(
      `SELECT "communityId", topic, title, body, category FROM public.business_feed_item WHERE id = $1`, [postId]).catch((err) => {
        this.logger.warn(`Related discovery post lookup failed for post ${postId}: ${err?.message || err}`);
        return [];
      });
    if (!p) return { ...(series ? { series } : {}), discussions: [], communities: [], businesses: [], ads: [], products: [], services: [] };
    const qb = this.feedRepo.createQueryBuilder('f')
      .leftJoin('f.business', 'b')
      .addSelect(['b.id', 'b.name', 'b.storeName', 'b.logo', 'b.businessLocation', 'b.isVerified', 'b.role'])
      .addSelect(p.communityId ? `CASE WHEN f."communityId" = ${Number(p.communityId)} THEN 0 ELSE 1 END` : '1', 'rel_rank')
      .addSelect(`GREATEST(f."createdAt", COALESCE((SELECT MAX(pc."createdAt") FROM public.post_comment pc
                   WHERE pc."postId" = f.id AND pc."isDeleted" = false), f."createdAt"))`, 'activity_at')
      .where('f.id <> :rid', { rid: postId })
      .andWhere('f.isActive = true')
      .andWhere(`f.type::text = 'moment'`)
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f'))
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 })
      .andWhere(NOT_MUTED_BY_VIEWER('f'));
    if (p.communityId && p.topic) qb.andWhere('(f."communityId" = :rc OR f.topic = :rt)', { rc: p.communityId, rt: p.topic });
    else if (p.communityId) qb.andWhere('f."communityId" = :rc', { rc: p.communityId });
    else if (p.topic) qb.andWhere('f.topic = :rt', { rt: p.topic });
    let rows: BusinessFeedItem[] = p.communityId || p.topic
      ? await qb.orderBy('rel_rank', 'ASC').addOrderBy('activity_at', 'DESC').take(5).getMany().catch(() => [])
      : [];
    // Every post gets suggestions: when the community/topic link finds nothing (or the post has none),
    // match the post's words against recent visible posts, using the same matcher as the ads.
    if (rows.length === 0) {
      const candidates = await qb.clone().orderBy('f.createdAt', 'DESC').take(300).getMany().catch(() => [] as BusinessFeedItem[]);
      rows = pickRelatedAds(p.title, p.body, p.category, candidates.map((c) => ({
        entity: c,
        title: `${c.title || ''} ${c.body || ''}`,
        subcategory: null as string | null,
        category: c.category ?? null,
      })))
        .slice(0, 5)
        .map((x) => x.entity);
    }
    const followed = await this.getFollowedSellerIds(viewerId);
    const discussions = await this.presentRealItems(rows, followed, []);
    const ids = discussions.map((d) => d.id);
    const counts = ids.length ? await this.feedRepo.query(
      `SELECT "postId", COUNT(*)::int AS n, MAX("createdAt") AS last FROM public.post_comment
        WHERE "postId" = ANY($1) AND "isDeleted" = false GROUP BY "postId"`, [ids]).catch(() => []) : [];
    const byId = new Map<number, any>(counts.map((c: any) => [Number(c.postId), c]));
    const communities = p.topic ? await this.feedRepo.query(
      `SELECT id, name, purpose, "memberCount", "topicKey" FROM public.community
        WHERE status = 'active' AND "joinPolicy" = 'open' AND "topicKey" = $1 AND id IS DISTINCT FROM $2
        ORDER BY "memberCount" DESC, id DESC LIMIT 3`, [p.topic, p.communityId || null]).catch(() => []) : [];
    // Content-to-Commerce Discovery V1:
    // 1) Prefer the explicit topic match already stored by seller enrichment.
    // 2) Also compare the post's own title/body/category with the seller's
    //    precomputed AI keywords/use-cases. This catches older and article posts
    //    that have no feed_topic key (for example a CCTV article with #CCTV).
    // No AI call runs during a visitor request; the matching evidence is already
    // stored on public commerce profiles. Keep visibility and profile-type gates.
    const postMatchText = expandTopicText(`${p.title || ''} ${p.body || ''} ${p.category || ''}`);
    const businesses = await this.feedRepo.query(
      `SELECT cp.id, cp."ownerId", cp.type, cp."displayName", cp.username, cp."photoUrl",
              cp.category, cp.location, cp."isVerified"
         FROM public.commerce_profile cp
        WHERE cp.status = 'active'
          AND cp."hiddenFromPublic" = false
          AND cp.type::text IN ('business', 'hub', 'agent', 'service_provider', 'transport_provider')
          AND cp."aiKeywords" IS NOT NULL
          AND (
            ($1::varchar IS NOT NULL AND (cp."aiKeywords"::jsonb -> 'topicMatches') ? $1)
            OR EXISTS (
              SELECT 1
                FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(cp."aiKeywords"::jsonb -> 'keywords') = 'array'
                       THEN cp."aiKeywords"::jsonb -> 'keywords' ELSE '[]'::jsonb END
                ) AS kw(value)
               WHERE length(trim(kw.value)) >= 4
                 AND lower(concat_ws(' ', $2, $3, $4)) LIKE '%' || lower(trim(kw.value)) || '%'
            )
            OR EXISTS (
              SELECT 1
                FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(cp."aiKeywords"::jsonb -> 'useCases') = 'array'
                       THEN cp."aiKeywords"::jsonb -> 'useCases' ELSE '[]'::jsonb END
                ) AS use_case(value)
               WHERE length(trim(use_case.value)) >= 5
                 AND lower(concat_ws(' ', $2, $3, $4)) LIKE '%' || lower(trim(use_case.value)) || '%'
            )
          )
        ORDER BY
          CASE WHEN $1::varchar IS NOT NULL
                 AND (cp."aiKeywords"::jsonb -> 'topicMatches') ? $1 THEN 0 ELSE 1 END,
          cp."isVerified" DESC, cp."followersCount" DESC, cp.id ASC
        LIMIT 6`,
      [p.topic || null, postMatchText, '', ''],
    ).catch((err) => {
      this.logger.warn(`Related discovery business query failed for post ${postId}: ${err?.message || err}`);
      return [];
    });
    // Related classified ads: public, active listings from visible profiles. Topic-aware matching
    // examines up to 1000 newest candidates and returns the strongest five.
    const adCandidates = await this.feedRepo.query(
      RELATED_AD_SQL(),
    ).catch((err) => {
      this.logger.warn(`Related discovery classified query failed for post ${postId}: ${err?.message || err}`);
      return [];
    });
    const ads = pickRelatedAds(p.title, p.body, p.category, adCandidates)
      .map((a: any) => ({ ...a, images: firstImages(a.images) }));
    // Products and services use the same topic-aware matcher and public visibility rules.
    // A product must be active, online and in stock; a service ad follows PUBLIC_SERVICE_AD (poster's ID verified after 14 Oct 2026).
    const productCandidates = await this.feedRepo.query(
      RELATED_PRODUCT_SQL(),
    ).catch((err) => {
      this.logger.warn(`Related discovery product query failed for post ${postId}: ${err?.message || err}`);
      return [];
    });
    const products = pickRelatedAds(p.title, p.body, p.category, productCandidates)
      .map((a: any) => ({ ...a, images: firstImages(a.images) }));
    const serviceCandidates = await this.feedRepo.query(
      RELATED_SERVICE_SQL(),
    ).catch((err) => {
      this.logger.warn(`Related discovery service query failed for post ${postId}: ${err?.message || err}`);
      return [];
    });
    const services = pickRelatedAds(p.title, p.body, p.category, serviceCandidates)
      .map((a: any) => ({ ...a, images: firstImages(a.images) }));
    return {
      ...(series ? { series } : {}),
      discussions: discussions.map((d) => ({ ...d, replyCount: Number(byId.get(d.id)?.n || 0), lastReplyAt: byId.get(d.id)?.last || null })),
      communities,
      businesses,
      ads,
      products,
      services,
    };
  }

  /**
   * Communities built for discussion (#374 D, owner approved 2026-11-16): a community's threads
   * as a list. Pinned first, then the most recent activity (a new post or a new reply). Each
   * row carries its reply count, the time of the last reply and, for a member, whether it has
   * news since `lastSeenAt` (their previous visit). Same visibility rules as the feed.
   */
  async getCommunityThreads(
    communityId: number, viewerId: number | null, page = 1, kind: string | null = null, lastSeenAt: Date | null = null,
    sort: 'latest' | 'top' | 'unanswered' = 'latest', search: string | null = null,
  ): Promise<{ items: any[]; total: number; unanswered: number }> {
    const limit = 20;
    const qb = this.feedRepo.createQueryBuilder('f')
      .leftJoin('f.business', 'b')
      .addSelect(['b.id', 'b.name', 'b.storeName', 'b.logo', 'b.businessLocation', 'b.reputationScore',
        'b.followersCount', 'b.isVerified', 'b.isOfficialStore', 'b.storeWhatsApp', 'b.phone', 'b.role'])
      .addSelect('CASE WHEN f."pinnedAt" IS NULL THEN 1 ELSE 0 END', 'pin_rank')
      .addSelect(`GREATEST(f."createdAt", COALESCE((SELECT MAX(pc."createdAt") FROM public.post_comment pc
                   WHERE pc."postId" = f.id AND pc."isDeleted" = false), f."createdAt"))`, 'activity_at')
      .where('f."communityId" = :cid', { cid: communityId })
      .andWhere('f.isActive = true')
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f'))
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 })
      .andWhere(NOT_MUTED_BY_VIEWER('f'));
    if (kind) qb.andWhere('f.intent::text = :ckind', { ckind: kind });
    // D2 (owner approved 2026-11-16): search inside the community, and three ways to sort.
    const words = String(search || '').trim().slice(0, 80);
    if (words) qb.andWhere('(f.title ILIKE :cq OR f.body ILIKE :cq)', { cq: `%${words.replace(/[\\%_]/g, (m) => `\\${m}`)}%` });
    const NO_REPLY = `NOT EXISTS (SELECT 1 FROM public.post_comment pu WHERE pu."postId" = f.id AND pu."isDeleted" = false)`;
    // Unanswered: what still waits for a first reply (polls are answered by voting).
    const unansweredQb = qb.clone().andWhere(NO_REPLY).andWhere(`f.intent::text IS DISTINCT FROM 'poll'`);
    if (sort === 'unanswered') qb.andWhere(NO_REPLY).andWhere(`f.intent::text IS DISTINCT FROM 'poll'`);
    if (sort === 'top') {
      qb.addSelect(`(SELECT COUNT(*) FROM public.post_comment pt WHERE pt."postId" = f.id AND pt."isDeleted" = false
                     AND pt."createdAt" > NOW() - INTERVAL '14 days')`, 'talk_14d')
        .orderBy('talk_14d', 'DESC').addOrderBy('activity_at', 'DESC');
    } else if (sort === 'unanswered') {
      qb.orderBy('f.createdAt', 'DESC');
    } else {
      qb.orderBy('pin_rank', 'ASC').addOrderBy('activity_at', 'DESC');
    }
    const [[rows, total], unanswered] = await Promise.all([
      qb.addOrderBy('f.id', 'DESC').skip((Math.max(page, 1) - 1) * limit).take(limit).getManyAndCount(),
      unansweredQb.getCount().catch(() => 0),
    ]);
    const [followed, savedIds] = await Promise.all([
      this.getFollowedSellerIds(viewerId),
      viewerId ? this.getSavedPostIds(viewerId) : Promise.resolve([]),
    ]);
    const items = await this.presentRealItems(rows, followed, savedIds);
    const ids = items.map((i) => i.id);
    const [replyRows, pollRows] = ids.length ? await Promise.all([
      this.feedRepo.query(
        `SELECT "postId", COUNT(*)::int AS n, MAX("createdAt") AS last FROM public.post_comment
          WHERE "postId" = ANY($1) AND "isDeleted" = false GROUP BY "postId"`, [ids]).catch(() => []),
      this.feedRepo.query(
        `SELECT p."postId", p."closesAt", p."resultPolicy", COALESCE(SUM(o."voteCount"), 0)::int AS votes,
                COALESCE(json_agg(json_build_object('label', o.label, 'votes', o."voteCount") ORDER BY o.position)
                  FILTER (WHERE o.id IS NOT NULL), '[]') AS options,
                EXISTS (SELECT 1 FROM public.post_poll_vote v WHERE v."pollId" = p.id AND v."userId" = $2) AS voted
           FROM public.post_poll p
           LEFT JOIN public.post_poll_option o ON o."pollId" = p.id WHERE p."postId" = ANY($1) GROUP BY p.id`, [ids, viewerId || 0]).catch(() => []),
    ]) : [[], []];
    // D2: who is talking: up to 3 recent repliers per discussion, newest first, as they appeared
    // (the profile they replied as).
    const talkers: any[] = ids.length ? await this.feedRepo.query(
      `SELECT pc."postId", pc."authorId", MAX(pc."createdAt") AS last,
              MAX(COALESCE(cp."displayName", u.name)) AS name, MAX(COALESCE(cp."photoUrl", u."avatarUrl")) AS photo
         FROM public.post_comment pc
         LEFT JOIN public."user" u ON u.id = pc."authorId"
         LEFT JOIN public.commerce_profile cp ON cp.id = pc."commerceProfileId"
        WHERE pc."postId" = ANY($1) AND pc."isDeleted" = false
        GROUP BY pc."postId", pc."authorId" ORDER BY last DESC`, [ids]).catch(() => []) : [];
    const people = new Map<number, Array<{ name: string; photo: string | null }>>();
    talkers.forEach((t) => {
      const list = people.get(Number(t.postId)) || [];
      if (list.length < 3) list.push({ name: t.name || '', photo: t.photo || null });
      people.set(Number(t.postId), list);
    });
    const replies = new Map<number, any>(replyRows.map((r: any) => [Number(r.postId), r]));
    const polls = new Map<number, any>(pollRows.map((r: any) => [Number(r.postId), r]));
    return {
      total,
      items: items.map((i) => {
        const r = replies.get(i.id);
        const lastReplyAt = r?.last ? new Date(r.last) : null;
        const activity = lastReplyAt && lastReplyAt > new Date(i.createdAt) ? lastReplyAt : new Date(i.createdAt);
        const poll = polls.get(i.id);
        const who = people.get(i.id) || [];
        const closed = poll ? new Date(poll.closesAt) <= new Date() : false;
        // Results only where the poll itself would show them (after voting, unless it says always or has closed).
        const showResults = !!poll && (poll.resultPolicy !== 'after_vote' || poll.voted || closed);
        const pollVotes = Number(poll?.votes || 0);
        return {
          ...i,
          replyCount: Number(r?.n || 0),
          participants: who,
          lastReplyBy: who[0]?.name || null,
          lastReplyAt,
          pinned: !!i.pinnedAt,
          unread: !!lastSeenAt && activity > lastSeenAt && Number(i.business?.id) !== Number(viewerId),
          poll: poll ? {
            closesAt: poll.closesAt, votes: pollVotes, closed, showResults, voted: !!poll.voted,
            options: (Array.isArray(poll.options) ? poll.options : []).slice(0, 4).map((o: any) => ({
              label: o.label,
              pct: showResults && pollVotes > 0 ? Math.round((Number(o.votes || 0) / pollVotes) * 100) : null,
            })),
          } : null,
        };
      }),
      unanswered: Number(unanswered || 0),
    };
  }

  /**
   * Hashtags (owner approved 2026-11-15): the posts that use one tag, for its page.
   * "top": what people talk about most, fading with age (the For You score without its
   * personal lifts); "latest": newest first. Same visibility, hidden-profile and mute rules as
   * the feed. Posts the viewer has already seen stay here: a tag page is a place to look, not
   * a feed that rotates.
   */
  async getHashtagPosts(key: string, viewerId: number | null, sort: 'top' | 'latest' = 'top', page = 1): Promise<{ items: any[]; total: number }> {
    const limit = 15;
    const qb = this.feedRepo.createQueryBuilder('f')
      .leftJoin('f.business', 'b')
      .addSelect(['b.id', 'b.name', 'b.storeName', 'b.logo', 'b.businessLocation', 'b.reputationScore',
        'b.followersCount', 'b.isVerified', 'b.isOfficialStore', 'b.storeWhatsApp', 'b.phone', 'b.role'])
      .where(`EXISTS (SELECT 1 FROM public.hashtag_usage hu JOIN public.hashtag h ON h.id = hu."hashtagId"
               WHERE hu."contentType" = 'moment' AND hu."contentId" = f.id AND h.key = :hashtagKey AND h.status = 'active')`,
        { hashtagKey: key })
      .andWhere('f.isActive = true')
      .andWhere('f."autoListing" = false')
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f'))
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 })
      .andWhere(NOT_MUTED_BY_VIEWER('f'));
    if (sort === 'latest') {
      qb.orderBy('f.createdAt', 'DESC');
    } else {
      qb.addSelect(this.talkDecayExpr(), 'tag_rank').orderBy('tag_rank', 'DESC').addOrderBy('f.createdAt', 'DESC');
    }
    const [rows, total] = await qb.skip((Math.max(page, 1) - 1) * limit).take(limit).getManyAndCount();
    const [followed, savedIds] = await Promise.all([
      this.getFollowedSellerIds(viewerId),
      viewerId ? this.getSavedPostIds(viewerId) : Promise.resolve([]),
    ]);
    return { items: await this.presentRealItems(rows, followed, savedIds), total };
  }

  /** Phase F: account ids behind these profiles, for the personal profiles among them. */
  private async personalOwnersOf(profileIds: number[]): Promise<number[]> {
    if (!profileIds.length) return [];
    const rows: CommerceProfile[] = await this.commerceProfileRepo.find({ where: { id: In(profileIds) } }).catch(() => [] as CommerceProfile[]);
    return [...new Set(rows.filter((p) => p.type === CommerceProfileType.PERSONAL && p.ownerId).map((p) => Number(p.ownerId)))];
  }

  /** Phase F: "X amesambaza" on a post that reached the viewer through a followed person's repost. */
  private async attachRepostedBy(items: any[], reposterUserIds: number[]): Promise<void> {
    const ids = items.map((i) => i.id).filter((id) => typeof id === 'number');
    if (!ids.length) return;
    const rows = await this.engageRepo.createQueryBuilder('e')
      .select('e."postId"', 'postId').addSelect('e."userId"', 'userId')
      .where('e."postId" IN (:...ids)', { ids })
      .andWhere('e.type = :t', { t: EngagementType.REPOST })
      .andWhere('e."userId" IN (:...reposterUserIds)', { reposterUserIds })
      .orderBy('e.id', 'DESC')
      .getRawMany().catch(() => []);
    if (!rows.length) return;
    const profiles: CommerceProfile[] = await this.commerceProfileRepo
      .find({ where: { ownerId: In(reposterUserIds), type: CommerceProfileType.PERSONAL } as any })
      .catch(() => [] as CommerceProfile[]);
    const byOwner = new Map<number, CommerceProfile>(profiles.map((p) => [Number(p.ownerId), p]));
    const firstReposter = new Map<number, number>();
    for (const r of rows) if (!firstReposter.has(Number(r.postId))) firstReposter.set(Number(r.postId), Number(r.userId));
    for (const item of items) {
      const uid = firstReposter.get(item.id);
      const p = uid ? byOwner.get(uid) : null;
      if (p) item.repostedBy = { commerceProfileId: p.id, name: p.displayName };
    }
  }

  /**
   * Phase C (2026-11-02): one post for its own page (PostDetail, share links,
   * notifications). Same rules as the feed: active, not from a hidden profile, and
   * visible to this viewer (a followers-only post answers "not found" to others).
   * Expired posts still open from a link; they only leave the feed.
   */
  async getPost(postId: number, viewerId?: number | null): Promise<any> {
    const post = await this.feedRepo
      .createQueryBuilder('f')
      .leftJoin('f.business', 'b')
      .addSelect([
        'b.id', 'b.name', 'b.storeName', 'b.logo', 'b.businessLocation', 'b.reputationScore',
        'b.followersCount', 'b.isVerified', 'b.isOfficialStore', 'b.storeWhatsApp', 'b.phone', 'b.role',
      ])
      .where('f.id = :postId', { postId })
      .andWhere('f.isActive = true')
      .andWhere(NOT_FROM_HIDDEN_PROFILE('f'))
      .andWhere(VISIBLE_TO_VIEWER('f'), { feedViewerId: viewerId || 0 })
      .getOne();
    if (!post) throw new NotFoundException('Chapisho halipatikani.');
    const [followed, savedIds, likedIds] = await Promise.all([
      this.getFollowedSellerIds(viewerId),
      viewerId ? this.getSavedPostIds(viewerId) : Promise.resolve([]),
      viewerId ? this.getLikedPostIds(viewerId) : Promise.resolve([]),
    ]);
    const [item] = await this.presentRealItems([post], followed, savedIds);
    return { ...item, isLiked: likedIds.includes(post.id) };
  }

  private async presentRealItems(
    items: any[],
    followedSellerIds: Set<number>,
    savedIds: (number | string)[],
  ): Promise<any[]> {
    // Resolve which CommerceProfile each real feed item was actually posted
    // as, so the card shows THAT business/agent/etc.'s own name/photo/
    // followers — not always the owning account's personal identity. This
    // was the root cause of a Moment posted while on a business profile
    // still displaying the owner's personal name in the Home feed: the
    // write path already stamped commerceProfileId correctly, but this read
    // path only ever joined the raw account (`f.business`/`b`) and never
    // looked at it. Items without a commerceProfileId (older content, or a
    // type where it doesn't apply) fall through to the account-level
    // `business` fields unchanged — never retro-guessed.
    const feedProfileIds = [
      ...new Set(
        items
          .map((f) => (f as any).commerceProfileId)
          .filter((id): id is number => !!id),
      ),
    ];
    const feedProfiles = feedProfileIds.length
      ? await this.commerceProfileRepo.find({ where: { id: In(feedProfileIds) } })
      : [];
    const feedProfileMap = new Map(feedProfiles.map((p) => [p.id, p]));

    // Social Home part 3: the community a post was made in, by name, for the card.
    const communityIdsOnPage = [...new Set(items.map((f) => (f as any).communityId).filter((id): id is number => !!id))];
    const communityRows: any[] = communityIdsOnPage.length
      ? await this.feedRepo.query(`SELECT id, name, "joinPolicy" FROM public.community WHERE id = ANY($1)`, [communityIdsOnPage]).catch(() => [])
      : [];
    const communityMap = new Map<number, any>(communityRows.map((c: any) => [Number(c.id), { id: Number(c.id), name: c.name, joinPolicy: c.joinPolicy }]));
    const weekWriter = this.writerWeek ? await this.writerWeek.winnerOwner().catch(() => null) : null;
    const guestViews = this.postViews
      ? await this.postViews.guestCounts(items.map((f) => Number(f.id)).filter((id) => Number.isFinite(id))).catch(() => new Map<number, number>())
      : new Map<number, number>();

    return items.map((f) => {
        const rawBiz = (f as any).business;
        const profile = (f as any).commerceProfileId
          ? feedProfileMap.get((f as any).commerceProfileId)
          : null;
        // I2B: the exact stamped profile is the only actor identity; an
        // unstamped/unknown row is explicitly actorResolved:false.
        const business = rawBiz
          ? {
              ...rawBiz,
              isFollowing: followedSellerIds.has(rawBiz.id),
              ...momentActorFields(profile, rawBiz.logo, rawBiz.isOfficialStore),
            }
          : rawBiz;
        return {
          ...f,
          imageUrl: stripLegacyPriceOverlay(f.imageUrl),
          isSaved: savedIds.includes(f.id),
          business,
          community: (f as any).communityId ? communityMap.get(Number((f as any).communityId)) || null : null,
          writerOfWeek: !!weekWriter && Number((f as any).businessId) === weekWriter,
          // Readers, like Reels views: signed-in readers (one each) plus guest browsers (one each).
          views: Number((f as any).viewCount || 0) + (guestViews.get(Number(f.id)) || 0),
        };
      });
  }
}
