/**
 * in-app-notification.service.ts — UPDATED with push triggers
 * Place at: src/notifications/in-app-notification.service.ts
 *
 * Changes from previous version:
 * - PushService injected
 * - Every notify() call also triggers a push notification
 * - Push is fire-and-forget (never blocks the main flow)
 */
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { Notification, NotificationAudienceScope, NotificationType } from './entities/notification.entity';
import { PushService } from './push.service';
import { CommunicationFeatureFlagsService } from '../communication/communication-feature-flags.service';
import { RoleContext } from '../role-context/role-context.types';
import { isDigestType } from './email-digest';
import { AccountRole, AccountRoleStatus, AccountRoleType, RoleProfileType } from '../role-context/entities/account-role.entity';

export interface NotifyTarget {
  email?: string;
  phone?: string;
  name?: string;
}

// Notifications show a short line. A long post or message must not be shown in full
// in the list or in a push; the full text stays on the post itself.
export const NOTIFICATION_BODY_MAX = 500;
export const NOTIFICATION_EXCERPT_MAX = 160;

export function excerpt(text: string | null | undefined, max: number): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

@Injectable()
export class InAppNotificationService {
  constructor(
    @InjectRepository(Notification)
    private repo: Repository<Notification>,
    @InjectRepository(AccountRole)
    private accountRoleRepo: Repository<AccountRole>,
    private readonly push: PushService,
    private readonly flags: CommunicationFeatureFlagsService,
  ) {}

  /**
   * Stage 2B item 4: the current permitted audience for a resolved
   * RoleContext. ACCOUNT is always included (never gated by active role);
   * ROLE/TRANSACTION match this exact accountRoleId; WORKSPACE matches this
   * exact workspace (RoleContext.profileType/profileId, same descriptor
   * Stage 1 already resolves for every operational role). Applied as a
   * WHERE clause on the query itself -- never "fetch userId-wide then
   * filter after the fact".
   */
  private applyAudienceScope(qb: ReturnType<Repository<Notification>['createQueryBuilder']>, roleContext: RoleContext): void {
    qb.andWhere(
      new Brackets((sub) => {
        sub.where('n.audienceScope = :accountScope', { accountScope: NotificationAudienceScope.ACCOUNT });
        sub.orWhere(
          '(n.audienceScope IN (:...roleScopes) AND n.recipientAccountRoleId = :accountRoleId)',
          { roleScopes: [NotificationAudienceScope.ROLE, NotificationAudienceScope.TRANSACTION], accountRoleId: roleContext.accountRoleId },
        );
        if (roleContext.profileType !== RoleProfileType.USER) {
          sub.orWhere(
            '(n.audienceScope = :workspaceScope AND n."recipientWorkspaceType" = :wsType AND n."recipientWorkspaceId" = :wsId)',
            { workspaceScope: NotificationAudienceScope.WORKSPACE, wsType: roleContext.profileType, wsId: roleContext.profileId },
          );
        }
      }),
    );
  }

  /** Same audience condition as applyAudienceScope, unaliased for use inside an UPDATE query builder. */
  private applyAudienceScopeUpdate(qb: any, roleContext: RoleContext): void {
    qb.andWhere(
      new Brackets((sub: any) => {
        sub.where('"audienceScope" = :accountScope', { accountScope: NotificationAudienceScope.ACCOUNT });
        sub.orWhere(
          '("audienceScope" IN (:...roleScopes) AND "recipientAccountRoleId" = :accountRoleId)',
          { roleScopes: [NotificationAudienceScope.ROLE, NotificationAudienceScope.TRANSACTION], accountRoleId: roleContext.accountRoleId },
        );
        if (roleContext.profileType !== RoleProfileType.USER) {
          sub.orWhere(
            '("audienceScope" = :workspaceScope AND "recipientWorkspaceType" = :wsType AND "recipientWorkspaceId" = :wsId)',
            { workspaceScope: NotificationAudienceScope.WORKSPACE, wsType: roleContext.profileType, wsId: roleContext.profileId },
          );
        }
      }),
    );
  }

  /**
   * Multi-Business Authority Stage 1B — classification of all 11 call
   * sites (per the mission's ACCOUNT_WIDE / ROLE_SPECIFIC /
   * WORKSPACE_SPECIFIC / TRANSACTION_SPECIFIC taxonomy):
   *
   *   BUYER-targeted (orderPlaced, orderCompleted, shipmentCreatedById):
   *   ROLE_SPECIFIC, but `buyer` sits in AccountRole's SINGULAR bucket
   *   (Migration 8's UQ_account_role_singular) -- structurally never
   *   ambiguous, unaffected by the fail-closed branch below in practice.
   *
   *   SELLER-targeted (orderPlaced, orderPaid, orderCompleted,
   *   reviewReceived, orderConfirmed/orderPlacedById/disputeRaisedById/
   *   payoutReleasedById legacy aliases): semantically WORKSPACE_SPECIFIC
   *   or TRANSACTION_SPECIFIC (an order/payout genuinely belongs to ONE
   *   business), but implemented today as plain ROLE_SPECIFIC because
   *   Order/Invoice/Payment carry no workspaceId of their own yet (NOT
   *   READY per the Business-First data-ownership audit -- out of this
   *   stage's scope). These are exactly the sites the fail-closed-on-
   *   ambiguity branch below protects.
   *
   *   No call site here is genuinely ACCOUNT_WIDE — a truly account-wide
   *   notification (e.g. shipmentCreated's own sender-facing variant)
   *   calls notify() directly with no resolveRoleAudience spread at all.
   */
  /**
   * Stage 2B item 6: resolves ROLE-scoped audience params for the event
   * helper methods below (orderPlaced, orderPaid, payoutReleased, etc.) --
   * their callers (orders.service.ts, warranty.service.ts, super-agents.
   * service.ts, ...) are NOT touched; the audience is resolved HERE,
   * inside the notification layer itself, which already has everything it
   * needs (the recipient's userId and which side of the transaction they
   * are). Returns {} (falls back to ACCOUNT/legacy_unscoped, exactly Stage
   * 2A's original behavior) if the recipient has no active AccountRole of
   * that type yet -- never guesses, never blocks the notification.
   */
  // Multi-Business Authority Stage 1B: fail-closed under ambiguity, never
  // guess. This was an unordered .findOne() on bare (userId, roleType) --
  // safe only while at most one AccountRole row of that type could exist
  // per user. Now that seller/super_agent/transport_provider/
  // service_provider roles may repeat (one per Business), arbitrarily
  // picking one risks stamping a notification with the WRONG business's
  // AccountRole/workspace -- e.g. an order-paid notification for Business
  // B getting attributed to Business A's Seller AccountRole, making it
  // invisible under Business B's own (correctly workspace-scoped, see
  // applyAudienceScope above) notification read.
  //
  // Per the mission's own explicit instruction, `ORDER BY id ASC` is
  // determinism, NOT a security/correctness boundary -- it is no longer
  // used to pick a role under ambiguity. Behavior now:
  //  - preferredWorkspaceType/Id supplied and matches exactly one role ->
  //    use it (fully correct, for the rare future caller that has one).
  //  - no preference, exactly ONE active role of that type exists -> use
  //    it (still fully safe -- no ambiguity, this is 100% of real
  //    accounts today).
  //  - no preference, 2+ active roles of that type exist (ambiguous) ->
  //    return {} and OMIT the operational audience entirely. This falls
  //    back to notify()'s own existing ACCOUNT-scope default (see its own
  //    comment) rather than guessing -- the safe, already-understood
  //    fallback shape, not a new concept. None of this method's callers
  //    (orders/warranty/super-agents event helpers) currently have a
  //    workspace-specific disambiguator to pass in, because the
  //    underlying transactions (Order, Invoice, Payment) don't carry a
  //    workspaceId of their own yet (confirmed NOT READY in the
  //    Business-First data-ownership audit) -- genuine per-Business
  //    correctness for these notifications requires that upstream work
  //    first, out of this stage's scope (see report). This omission-on-
  //    ambiguity is what makes it safe to ship Migration 8 before that
  //    work exists: today there is always at most one match anyway
  //    (creation guards on Seller/SuperAgent/TransportProvider/
  //    ServiceProvider still block a second one from ever being created),
  //    so this branch is a dormant safety net, not a behavior change for
  //    any real account.
  private async resolveRoleAudience(
    userId: number | undefined | null,
    roleType: AccountRoleType,
    preferredWorkspaceType?: string | null,
    preferredWorkspaceId?: number | null,
  ): Promise<{
    audienceScope?: NotificationAudienceScope;
    recipientAccountRoleId?: number;
    recipientWorkspaceType?: string;
    recipientWorkspaceId?: number;
  }> {
    if (!userId) return {};
    let role: AccountRole | null = null;
    if (preferredWorkspaceType && preferredWorkspaceId != null) {
      role = await this.accountRoleRepo.findOne({
        where: {
          userId,
          roleType,
          status: AccountRoleStatus.ACTIVE,
          profileType: preferredWorkspaceType as RoleProfileType,
          profileId: preferredWorkspaceId,
        },
      });
    }
    if (!role) {
      const matches = await this.accountRoleRepo.find({
        where: { userId, roleType, status: AccountRoleStatus.ACTIVE },
        order: { id: 'ASC' },
      });
      // 2+ matches with no disambiguator: genuinely ambiguous. Omit the
      // operational audience rather than guess -- see this method's own
      // comment above.
      role = matches.length === 1 ? matches[0] : null;
    }
    if (!role) return {};
    const workspace =
      role.profileType && role.profileType !== RoleProfileType.USER && role.profileId != null
        ? { recipientWorkspaceType: role.profileType as string, recipientWorkspaceId: role.profileId }
        : {};
    return { audienceScope: NotificationAudienceScope.ROLE, recipientAccountRoleId: role.id, ...workspace };
  }

  // ── Core notify — saves in-app + fires push ───────────────────────────────
  // Stage 2: audience params are all optional and additive. A call site
  // that doesn't pass them gets audienceScope: ACCOUNT (the entity's own
  // default) -- i.e. every existing caller keeps behaving exactly as
  // before, visible account-wide regardless of active role. Only call
  // sites updated to resolve a real operational recipient (server-side,
  // never a client-supplied id) pass ROLE/WORKSPACE/TRANSACTION explicitly.
  async notify(params: {
    userId: number;
    type: NotificationType | string;
    title: string;
    body: string;
    icon?: string;
    actionPage?: string;
    actionParam?: string;
    actionCommerceProfileId?: number;
    orderId?: number;
    trackingNumber?: string;
    audienceScope?: NotificationAudienceScope | string;
    recipientAccountRoleId?: number;
    recipientWorkspaceType?: string;
    recipientWorkspaceId?: number;
    sourceType?: string;
    sourceId?: number;
    actionRouteKey?: string;
    actionParams?: Record<string, any>;
    classificationStatus?: string;
    // Owner approved 2026-12-13: also send this one in the daily social email digest.
    emailDigest?: boolean;
    // Owner approved 2026-12-13: send this one email within about 5 minutes (new messages).
    emailInstant?: boolean;
  }): Promise<Notification> {
    const notif = await this.repo.save(
      this.repo.create({
        userId: params.userId,
        type: params.type,
        title: params.title,
        body: excerpt(params.body, NOTIFICATION_BODY_MAX),
        icon: params.icon || '🔔',
        actionPage: params.actionPage || null,
        actionParam: params.actionParam || null,
        actionCommerceProfileId: params.actionCommerceProfileId || null,
        orderId: params.orderId || null,
        trackingNumber: params.trackingNumber || null,
        isRead: false,
        audienceScope: params.audienceScope || NotificationAudienceScope.ACCOUNT,
        recipientAccountRoleId: params.recipientAccountRoleId ?? null,
        recipientWorkspaceType: params.recipientWorkspaceType ?? null,
        recipientWorkspaceId: params.recipientWorkspaceId ?? null,
        sourceType: params.sourceType ?? null,
        sourceId: params.sourceId ?? null,
        actionRouteKey: params.actionRouteKey ?? null,
        actionParams: params.actionParams ?? null,
        classificationStatus: params.classificationStatus || (params.recipientAccountRoleId ? 'resolved' : 'legacy_unscoped'),
      }),
    );

    // Social email digest (owner approved 2026-12-13): queue the event for the person's daily email.
    if (params.emailInstant || params.emailDigest || isDigestType(params.type)) {
      this.repo.manager.query(
        `INSERT INTO public.notification_email_queue ("userId", title, body, "actionUrl", instant)
         SELECT u.id, $2, $3, $4, $5 FROM public."user" u
          WHERE u.id = $1 AND u.email IS NOT NULL AND u."emailVerifiedAt" IS NOT NULL AND u."emailDigestOff" = false`,
        [params.userId, params.title.slice(0, 200), excerpt(params.body, NOTIFICATION_BODY_MAX), `${process.env.FRONTEND_URL || 'https://kentexa.com'}/?notificationId=${notif.id}`, params.emailInstant === true],
      ).catch(() => undefined);
    }

    // Fire push — non-blocking, never throws
    this.push
      .sendToUser(params.userId, {
        title: params.title,
        body: excerpt(params.body, NOTIFICATION_BODY_MAX),
        icon: '/logo512.png',
        // The app's URL router has no ?page= handler. Open the notification
        // inbox so the user can follow the existing role-aware action link.
        url: `/?notificationId=${notif.id}`,
        tag: params.type,
      })
      .catch(() => {});

    return notif;
  }

  // ── Event helpers ─────────────────────────────────────────────────────────

  async orderPlaced(
    buyer: NotifyTarget,
    seller: NotifyTarget,
    orderId: number,
    productName: string,
    sellerCommerceProfileId?: number | null,
  ) {
    const buyerUser = await this.getUserByPhone(buyer.phone);
    const sellerUser = await this.getUserByPhone(seller.phone);

    if (buyerUser) {
      await this.notify({
        userId: buyerUser.id,
        type: NotificationType.ORDER_PLACED,
        title: '✅ Agizo Limepokelewa',
        body: `Agizo lako la "${productName}" limepokelewa. Subiri uthibitisho wa muuzaji.`,
        actionPage: 'MyOrders',
        actionParam: String(orderId),
        orderId,
        icon: '📦',
        sourceType: 'order',
        sourceId: orderId,
        ...(await this.resolveRoleAudience(buyerUser.id, AccountRoleType.BUYER)),
      });
    }
    if (sellerUser) {
      await this.notify({
        userId: sellerUser.id,
        type: NotificationType.ORDER_PLACED,
        title: '🛒 Agizo Jipya!',
        body: `${buyer.name || 'Mnunuzi'} amenunua "${productName}". Tuma haraka!`,
        actionPage: 'SellerOrders',
        actionParam: String(orderId),
        actionCommerceProfileId: sellerCommerceProfileId || undefined,
        orderId,
        icon: '🛒',
        sourceType: 'order',
        sourceId: orderId,
        ...(await this.resolveRoleAudience(sellerUser.id, AccountRoleType.SELLER)),
      });
    }
  }

  async orderPaid(
    buyer: NotifyTarget,
    seller: NotifyTarget,
    orderId: number,
    amount: number,
    sellerCommerceProfileId?: number | null,
  ) {
    const sellerUser = await this.getUserByPhone(seller.phone);
    if (sellerUser) {
      await this.notify({
        userId: sellerUser.id,
        type: NotificationType.ORDER_PAID,
        title: '💰 Malipo Yamepokelewa!',
        body: `TZS ${Number(amount).toLocaleString()} imewekwa kwenye escrow. Tuma bidhaa.`,
        actionPage: 'SellerOrders',
        actionParam: String(orderId),
        actionCommerceProfileId: sellerCommerceProfileId || undefined,
        orderId,
        icon: '💰',
        sourceType: 'order',
        sourceId: orderId,
        ...(await this.resolveRoleAudience(sellerUser.id, AccountRoleType.SELLER)),
      });
    }
  }

  async orderCompleted(
    seller: NotifyTarget,
    buyer: NotifyTarget,
    orderId: number,
    sellerAmount: number,
    sellerCommerceProfileId?: number | null,
  ) {
    const sellerUser = await this.getUserByPhone(seller.phone);
    const buyerUser = await this.getUserByPhone(buyer.phone);

    if (sellerUser) {
      await this.notify({
        userId: sellerUser.id,
        type: NotificationType.ORDER_CONFIRMED,
        title: '🎉 Bidhaa Imetolewa — Pata Malipo!',
        body: `Mnunuzi amethibitisha utoaji. TZS ${Number(sellerAmount).toLocaleString()} itatolewa hivi karibuni.`,
        actionPage: 'SellerPayouts',
        actionParam: String(orderId),
        actionCommerceProfileId: sellerCommerceProfileId || undefined,
        orderId,
        icon: '🎉',
        sourceType: 'order',
        sourceId: orderId,
        ...(await this.resolveRoleAudience(sellerUser.id, AccountRoleType.SELLER)),
      });
    }
    if (buyerUser) {
      await this.notify({
        userId: buyerUser.id,
        type: NotificationType.ORDER_CONFIRMED,
        title: '📦 Asante kwa Ununuzi!',
        body: 'Bidhaa imekufikia. Karibuni tena KenteXa!',
        actionPage: 'MyOrders', // was 'Orders' — that's the ADMIN dashboard, not a buyer-reachable page
        actionParam: String(orderId),
        orderId,
        icon: '⭐',
        sourceType: 'order',
        sourceId: orderId,
        ...(await this.resolveRoleAudience(buyerUser.id, AccountRoleType.BUYER)),
      });
    }
  }

  async shipmentCreated(
    superAgent: NotifyTarget,
    sender: NotifyTarget,
    trackingNumber: string,
    destination: string,
  ) {
    const senderUser = await this.getUserByPhone(sender.phone);
    if (senderUser) {
      await this.notify({
        userId: senderUser.id,
        type: NotificationType.SHIPMENT_CREATED,
        title: '📦 Kifurushi Kimesajiliwa',
        body: `Kifurushi chako ${trackingNumber} kuelekea ${destination} kimesajiliwa.`,
        actionPage: 'TrackParcel',
        actionParam: trackingNumber,
        trackingNumber,
        icon: '📦',
      });
    }
  }

  async payoutReleased(
    seller: NotifyTarget,
    orderId: number,
    amount: number,
    sellerCommerceProfileId?: number | null,
  ) {
    const sellerUser = await this.getUserByPhone(seller.phone);
    if (sellerUser) {
      await this.notify({
        userId: sellerUser.id,
        type: NotificationType.ORDER_CONFIRMED,
        title: '💸 Malipo Yatumwa!',
        body: `TZS ${Number(amount).toLocaleString()} inatumwa kwenye akaunti yako.`,
        actionPage: 'SellerPayouts',
        actionParam: String(orderId),
        actionCommerceProfileId: sellerCommerceProfileId || undefined,
        orderId,
        icon: '💸',
      });
    }
  }

  async reviewReceived(
    sellerId: number,
    rating: number,
    productName: string,
    productId?: number,
    commerceProfileId?: number | null,
  ) {
    const stars = '⭐'.repeat(rating);
    await this.notify({
      userId: sellerId,
      type: NotificationType.ORDER_CONFIRMED,
      title: `${stars} Tathmini Mpya`,
      body: `"${productName}" imepata tathmini ya nyota ${rating}.`,
      actionPage: productId ? 'ProductDetail' : 'SellerDashboard',
      actionParam: productId ? String(productId) : undefined,
      actionCommerceProfileId: commerceProfileId || undefined,
      icon: '⭐',
      ...(await this.resolveRoleAudience(sellerId, AccountRoleType.SELLER)),
    });
  }

  async disputeRaised(
    seller: NotifyTarget,
    buyer: NotifyTarget,
    orderId: number,
    sellerCommerceProfileId?: number | null,
  ) {
    const sellerUser = await this.getUserByPhone(seller.phone);
    if (sellerUser) {
      await this.notify({
        userId: sellerUser.id,
        type: NotificationType.ORDER_PLACED,
        title: '⚠️ Malalamiko Yamewasilishwa',
        body: 'Mnunuzi amefungua shauri. Toa maelezo yako haraka.',
        actionPage: 'SellerOrders',
        actionParam: String(orderId),
        actionCommerceProfileId: sellerCommerceProfileId || undefined,
        orderId,
        icon: '⚠️',
      });
    }
  }

  async newFollower(
    businessUserId: number,
    followerName: string,
    followerId?: number,
    followedProfileName?: string,
  ) {
    // actionCommerceProfileId must identify the FOLLOWER's own profile, not
    // the profile that was just followed (the recipient's own) — passing
    // the latter here used to make tapping "new follower" land the
    // recipient on their OWN profile instead of the follower's, since
    // CommerceProfile.js's resolver treats a present commerceProfileId as
    // absolute and ignores the target user id entirely. Leaving it unset
    // lets that resolver fall back to /profiles/for-user/{followerId},
    // which correctly picks the follower's personal profile.
    await this.notify({
      userId: businessUserId,
      type: NotificationType.FOLLOW,
      title: '👤 Mfuataji Mpya!',
      body: followedProfileName
        ? `${followerName} ameanza kufuata ${followedProfileName}.`
        : `${followerName} ameanza kufuata biashara yako.`,
      actionPage: 'CommerceProfile',
      actionParam: followerId ? String(followerId) : undefined,
      icon: '👤',
    });
  }

  // Fired instead of newFollower() when the recipient already followed the
  // new follower first — i.e. this is a reciprocal follow-back, not a cold
  // new follow. Same destination-resolution note as newFollower() above.
  async followedBack(businessUserId: number, followerName: string, followerId?: number) {
    await this.notify({
      userId: businessUserId,
      type: NotificationType.FOLLOW_BACK,
      title: '🤝 Amekufuata Tena!',
      body: `${followerName} amekufuata pia sasa.`,
      actionPage: 'CommerceProfile',
      actionParam: followerId ? String(followerId) : undefined,
      icon: '🤝',
    });
  }

  async businessFeedPost(
    followerUserId: number,
    businessName: string,
    postTitle: string,
    sellerId: number,
    commerceProfileId?: number | null,
    feedPostId?: number,
  ) {
    await this.notify({
      userId: followerUserId,
      type: NotificationType.ORDER_PLACED,
      title: `📢 ${businessName}`,
      body: excerpt(postTitle, NOTIFICATION_EXCERPT_MAX),
      actionPage: 'CommerceProfile',
      actionParam: feedPostId ? `${sellerId}-feed-${feedPostId}` : String(sellerId),
      actionCommerceProfileId: commerceProfileId || undefined,
      icon: '📢',
      emailDigest: true,
    });
  }

  // ── Read management ───────────────────────────────────────────────────────
  // Stage 2B: roleContext is optional on every method below. Omitted (every
  // pre-Stage-2B caller), behavior is byte-for-byte unchanged -- the
  // account-wide userId query. Passed AND SCOPED_NOTIFICATION_READ is on,
  // the query itself (not a post-fetch filter) is additionally constrained
  // to ACCOUNT-scope rows plus ROLE/WORKSPACE/TRANSACTION rows matching the
  // resolved context -- never `notification.userId = currentUser` alone for
  // an operational (non-ACCOUNT) row.
  async getMyNotifications(userId: number, page = 1, limit = 30, roleContext?: RoleContext) {
    const qb = this.repo.createQueryBuilder('n').where('n.userId = :userId', { userId });
    if (roleContext && this.flags.isEnabled('SCOPED_NOTIFICATION_READ')) {
      this.applyAudienceScope(qb, roleContext);
    }
    const [items, total] = await qb
      .orderBy('n.createdAt', 'DESC')
      .take(limit)
      .skip((page - 1) * limit)
      .getManyAndCount();
    return { items, total, unread: items.filter((n) => !n.isRead).length };
  }

  async getNotificationById(userId: number, id: number, roleContext: RoleContext): Promise<Notification | null> {
    const qb = this.repo.createQueryBuilder('n')
      .where('n.id = :id AND n.userId = :userId', { id, userId });
    // Push deep links must obey the same active audience as Activity reads.
    if (this.flags.isEnabled('SCOPED_NOTIFICATION_READ')) this.applyAudienceScope(qb, roleContext);
    return qb.getOne();
  }

  async markRead(userId: number, notifId: number, roleContext?: RoleContext) {
    if (roleContext && this.flags.isEnabled('SCOPED_NOTIFICATION_READ')) {
      const qb = this.repo
        .createQueryBuilder()
        .update(Notification)
        .set({ isRead: true, readAt: new Date() })
        .where('id = :notifId AND "user_id" = :userId', { notifId, userId });
      this.applyAudienceScopeUpdate(qb, roleContext);
      await qb.execute();
      return;
    }
    await this.repo.update(
      { id: notifId, userId },
      { isRead: true, readAt: new Date() },
    );
  }

  async markAllRead(userId: number, roleContext?: RoleContext) {
    if (roleContext && this.flags.isEnabled('SCOPED_NOTIFICATION_READ')) {
      const qb = this.repo
        .createQueryBuilder()
        .update(Notification)
        .set({ isRead: true, readAt: new Date() })
        .where('"user_id" = :userId AND "isRead" = false', { userId });
      this.applyAudienceScopeUpdate(qb, roleContext);
      await qb.execute();
      return;
    }
    await this.repo.update(
      { userId, isRead: false },
      { isRead: true, readAt: new Date() },
    );
  }

  // Bridges the two "unread" systems that otherwise never talk to each
  // other: opening a conversation zeroes Conversation.unreadCount/
  // buyerUnreadCount (ConversationService), but that never touched this
  // Notification table, so the bell/profile badge (fed by getUnreadCount
  // below) kept showing stale message-notification counts after a user had
  // already read everything in the Inbox. There's no conversationId FK on
  // Notification, so this correlates on the same (actionPage, actionParam)
  // deep-link pair conversation.service.ts already sets when it creates a
  // message notification — precise because that pair is how the frontend
  // itself finds its way back to one specific conversation.
  async markReadByAction(
    userId: number,
    actionPage: string,
    actionParam: string,
  ): Promise<void> {
    await this.repo.update(
      { userId, actionPage, actionParam, isRead: false },
      { isRead: true, readAt: new Date() },
    );
  }

  async getUnreadCount(userId: number, roleContext?: RoleContext): Promise<number> {
    if (roleContext && this.flags.isEnabled('SCOPED_NOTIFICATION_READ')) {
      const qb = this.repo
        .createQueryBuilder('n')
        .where('n.userId = :userId AND n.isRead = false', { userId });
      this.applyAudienceScope(qb, roleContext);
      return qb.getCount();
    }
    return this.repo.count({ where: { userId, isRead: false } });
  }

  // ── Backward-compatible aliases (old signature → new) ────────────────────

  // Old: orderConfirmed(sellerId, orderId, productName, rating?, review?)
  async orderConfirmed(
    sellerId: number,
    orderId: number,
    productName: string,
    rating?: number,
    review?: string,
    sellerCommerceProfileId?: number | null,
  ) {
    await this.notify({
      userId: sellerId,
      type: NotificationType.ORDER_CONFIRMED,
      title: rating
        ? `${'⭐'.repeat(rating)} Tathmini Mpya`
        : '🎉 Bidhaa Imetolewa!',
      body: rating
        ? `"${productName}" imepata tathmini ya nyota ${rating}.${review ? ' "' + review + '"' : ''}`
        : `Mnunuzi amethibitisha utoaji wa "${productName}". Pata malipo yako!`,
      actionPage: 'SellerOrders',
      actionParam: String(orderId),
      actionCommerceProfileId: sellerCommerceProfileId || undefined,
      orderId,
      icon: rating ? '⭐' : '🎉',
      sourceType: 'order',
      sourceId: orderId,
      ...(await this.resolveRoleAudience(sellerId, AccountRoleType.SELLER)),
    });
  }

  // Old: orderPlaced(sellerId, orderId, trackingNumber, productName)
  // overloaded — the new signature uses NotifyTarget objects
  // Keep both working by detecting if first arg is a number or object
  async orderPlacedById(
    sellerId: number,
    orderId: number,
    trackingNumber: string,
    productName: string,
    sellerCommerceProfileId?: number | null,
    resellerLabel?: string | null,
  ) {
    await this.notify({
      userId: sellerId,
      type: NotificationType.ORDER_PLACED,
      title: '🛒 Agizo Jipya!',
      body: resellerLabel
        ? `Agizo jipya la "${productName}" kupitia ${resellerLabel}. Nambari: ${trackingNumber}`
        : `Agizo jipya la "${productName}" limepokelewa. Nambari: ${trackingNumber}`,
      actionPage: 'SellerOrders',
      actionParam: String(orderId),
      actionCommerceProfileId: sellerCommerceProfileId || undefined,
      orderId,
      icon: '🛒',
      sourceType: 'order',
      sourceId: orderId,
      ...(await this.resolveRoleAudience(sellerId, AccountRoleType.SELLER)),
    });
  }

  // Old: disputeRaised(sellerId, orderId, trackingNumber)
  async disputeRaisedById(
    sellerId: number,
    orderId: number,
    trackingNumber: string,
    sellerCommerceProfileId?: number | null,
  ) {
    await this.notify({
      userId: sellerId,
      type: NotificationType.ORDER_PLACED,
      title: '⚠️ Malalamiko Yamewasilishwa',
      body: `Mnunuzi amefungua shauri kwa agizo ${trackingNumber}. Toa maelezo yako haraka.`,
      actionPage: 'SellerOrders',
      actionParam: String(orderId),
      actionCommerceProfileId: sellerCommerceProfileId || undefined,
      orderId,
      icon: '⚠️',
      sourceType: 'order',
      sourceId: orderId,
      ...(await this.resolveRoleAudience(sellerId, AccountRoleType.SELLER)),
    });
  }

  // Old: payoutReleased(sellerId, amount, orderId)
  async payoutReleasedById(
    sellerId: number,
    amount: number,
    orderId: number,
    sellerCommerceProfileId?: number | null,
  ) {
    await this.notify({
      userId: sellerId,
      type: NotificationType.ORDER_CONFIRMED,
      title: '💸 Malipo Yatumwa!',
      body: `TZS ${Number(amount).toLocaleString()} inatumwa kwenye akaunti yako.`,
      actionPage: 'SellerPayouts',
      actionParam: String(orderId),
      actionCommerceProfileId: sellerCommerceProfileId || undefined,
      orderId,
      icon: '💸',
      sourceType: 'order',
      sourceId: orderId,
      ...(await this.resolveRoleAudience(sellerId, AccountRoleType.SELLER)),
    });
  }

  // Old: shipmentCreated(buyerId|null, trackingNumber, description, ...)
  async shipmentCreatedById(
    buyerId: number | null,
    trackingNumber: string,
    description?: string,
    destination?: string,
  ) {
    if (!buyerId) return;
    await this.notify({
      userId: buyerId,
      type: NotificationType.SHIPMENT_CREATED,
      title: '📦 Kifurushi Kimesajiliwa',
      body: `Kifurushi chako ${trackingNumber}${destination ? ' kuelekea ' + destination : ''} kimesajiliwa.`,
      actionPage: 'TrackParcel',
      actionParam: trackingNumber,
      trackingNumber,
      icon: '📦',
      ...(await this.resolveRoleAudience(buyerId, AccountRoleType.BUYER)),
    });
  }

  // markAllRead without second arg (controller calls with just userId) --
  // delegates straight to the scoped-capable markAllRead above.
  async markAllReadById(userId: number, roleContext?: RoleContext) {
    return this.markAllRead(userId, roleContext);
  }

  // ── Helper ────────────────────────────────────────────────────────────────
  private async getUserByPhone(phone?: string): Promise<{ id: number } | null> {
    if (!phone) return null;
    try {
      const result = await this.repo.query(
        'SELECT id FROM "user" WHERE phone = $1 LIMIT 1',
        [phone],
      );
      return result?.[0] || null;
    } catch {
      return null;
    }
  }
}
