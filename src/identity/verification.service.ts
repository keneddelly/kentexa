import { Injectable, Inject, ConflictException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import {
  IdentityProfile,
  IdentityVerificationStatus,
  IdentityDocumentType,
} from './entities/identity-profile.entity';
import { IdentityVerificationAudit } from './entities/identity-verification-audit.entity';
import { BusinessDocument } from './entities/business-document.entity';
import {
  SellerProfile,
  SellerStatus,
  SellerVerificationTier,
} from '../seller/entities/seller-profile.entity';
import { SuperAgent, SuperAgentStatus } from '../super-agents/entities/super-agent.entity';
import { Referral, ReferralStatus } from './entities/referral.entity';
import { ReferralReward } from './entities/referral-reward.entity';
import { Feature, FEATURE_REQUIREMENTS, FEATURES_ALLOWING_PENDING_ID } from './verification.constants';
import type { IdentityVerificationProvider } from './providers/identity-verification-provider.interface';
import { IDENTITY_VERIFICATION_PROVIDER } from './identity.tokens';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';

function normalizeDateOfBirth(value: string): string {
  const raw = String(value || '').trim();
  let year: number;
  let month: number;
  let day: number;

  const iso = /^(\\d{4})-(\\d{1,2})-(\\d{1,2})$/.exec(raw);
  const local = /^(\\d{1,2})[\\/.-](\\d{1,2})[\\/.-](\\d{4})$/.exec(raw);
  if (iso) {
    year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]);
  } else if (local) {
    day = Number(local[1]); month = Number(local[2]); year = Number(local[3]);
  } else {
    throw new ConflictException('Tarehe ya kuzaliwa iwe DD/MM/YYYY au YYYY-MM-DD.');
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > new Date().getUTCFullYear() || date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new ConflictException('Tarehe ya kuzaliwa si sahihi.');
  }
  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
}

const LEVEL_LABEL: Record<number, string> = {
  0: 'Basic Account',
  1: 'Verified Individual',
  2: 'Verified Seller',
  3: 'Trusted/Verified Business',
  4: 'Super Agent',
};

@Injectable()
export class VerificationService {
  constructor(
    @InjectRepository(IdentityProfile)
    private identityRepo: Repository<IdentityProfile>,
    @InjectRepository(IdentityVerificationAudit)
    private auditRepo: Repository<IdentityVerificationAudit>,
    @InjectRepository(SellerProfile)
    private sellerProfileRepo: Repository<SellerProfile>,
    @InjectRepository(SuperAgent)
    private superAgentRepo: Repository<SuperAgent>,
    @InjectRepository(BusinessDocument)
    private businessDocRepo: Repository<BusinessDocument>,
    @InjectRepository(Referral)
    private referralRepo: Repository<Referral>,
    @InjectRepository(ReferralReward)
    private referralRewardRepo: Repository<ReferralReward>,
    @Inject(IDENTITY_VERIFICATION_PROVIDER)
    private provider: IdentityVerificationProvider,
    private activityEvents: ActivityEventService,
  ) {}

  async getIdentityProfile(userId: number): Promise<IdentityProfile | null> {
    return this.identityRepo.findOne({ where: { user: { id: userId } } });
  }

  // 0-4, computed fresh every call from real records — never stored
  // redundantly, so there is nothing for a client to spoof (spec section
  // 32: identityVerified/sellerVerified/etc. must always be backend-derived).
  async getLevel(userId: number): Promise<number> {
    const identity = await this.getIdentityProfile(userId);
    // A submitted document is awaiting review; it cannot authorize money,
    // custody, or regulated operational authority until approved.
    const level1 = identity?.status === IdentityVerificationStatus.VERIFIED;
    if (!level1) return 0;

    const sellerProfile = await this.sellerProfileRepo.findOne({
      where: { user: { id: userId } },
    });
    const superAgent = await this.superAgentRepo.findOne({
      where: { user: { id: userId } },
    });

    if (superAgent?.status === SuperAgentStatus.ACTIVE) return 4;

    const level2 = sellerProfile?.status === SellerStatus.APPROVED;
    if (!level2) return 1;

    // Real business-document review (Phase 2), not the admin's old free-
    // text verificationTier choice — that field is now just a synced
    // display value (see reviewBusinessDocuments below), never the gate.
    const level3 =
      sellerProfile?.sellerType === 'business' &&
      sellerProfile?.businessDocumentsStatus === IdentityVerificationStatus.VERIFIED;
    if (level3) return 3;

    return 2;
  }

  async canUseFeature(userId: number, feature: Feature): Promise<boolean> {
    const level = await this.getLevel(userId);
    return level >= FEATURE_REQUIREMENTS[feature];
  }

  // Centralizes the check-then-throw pattern every gated controller needs
  // (classifieds/create, seller/apply, super-agents/apply, wallet/withdraw
  // each used to inline their own copy of this). Differentiates WHY a
  // caller is blocked so the frontend can route them correctly instead of
  // always showing "verify your identity": NOT_SUBMITTED/REJECTED are
  // genuinely an identity problem the VerifyIdentityModal flow fixes;
  // PENDING remains below Level 1 until an admin approves it; a level-1-clear user still short of a
  // HIGHER requirement (e.g. CREATE_PRODUCT needs an approved seller
  // application too) is missing something resubmitting NIDA can't fix, so
  // that gets its own distinct code rather than a misleading identity
  // prompt.
  async requireFeature(userId: number, feature: Feature): Promise<void> {
    const level = await this.getLevel(userId);
    const requiredLevel = FEATURE_REQUIREMENTS[feature];
    if (level >= requiredLevel) return;

    if (level === 0) {
      const identity = await this.getIdentityProfile(userId);
      // Sent and waiting is enough for these (asking to sell); approval still needs it checked.
      if (FEATURES_ALLOWING_PENDING_ID.has(feature) && requiredLevel <= 1
        && identity?.status === IdentityVerificationStatus.PENDING) return;
      if (identity?.status === IdentityVerificationStatus.REJECTED) {
        throw new ForbiddenException({
          code: 'VERIFICATION_REJECTED',
          requiredLevel,
          rejectionReason: identity.rejectionReason || null,
          message:
            'Your identity verification was rejected. Please resubmit your NIDA details.',
        });
      }
      throw new ForbiddenException({
        code: 'VERIFICATION_REQUIRED',
        requiredLevel,
        message: 'Verify your identity before continuing on Kentexa.',
      });
    }

    // Identity itself is fine — the missing piece is an approved seller
    // application. Two genuinely different situations share this branch:
    // never applied at all (e.g. reached SellerProducts.js's create form
    // without ever going through /seller/apply — the dashboard itself is
    // intentionally ungated as a discovery surface) vs applied and still
    // awaiting admin review. Conflating them as one "pending approval"
    // message would be actively wrong for the first case.
    const sellerProfile = await this.sellerProfileRepo.findOne({
      where: { user: { id: userId } },
    });
    if (!sellerProfile) {
      throw new ForbiddenException({
        code: 'SELLER_APPLICATION_REQUIRED',
        requiredLevel,
        currentLevel: level,
        message: 'Apply to become a seller before continuing.',
      });
    }
    throw new ForbiddenException({
      code: 'SELLER_APPROVAL_PENDING',
      requiredLevel,
      currentLevel: level,
      sellerStatus: sellerProfile.status,
      message: 'Your seller application is still pending approval.',
    });
  }

  async getMissingRequirements(
    userId: number,
    feature: Feature,
  ): Promise<{ level: number; requiredLevel: number; missing: string[] }> {
    const level = await this.getLevel(userId);
    const requiredLevel = FEATURE_REQUIREMENTS[feature];
    const missing: string[] = [];
    if (level < requiredLevel) {
      for (let l = level + 1; l <= requiredLevel; l++) {
        missing.push(LEVEL_LABEL[l] || `Level ${l}`);
      }
    }
    return { level, requiredLevel, missing };
  }

  // ── Submit / review — the actual state transitions ────────────────────────

  async submit(
    user: User,
    data: {
      idType: IdentityDocumentType;
      idNumber: string;
      legalName: string;
      dateOfBirth: string;
      idDocumentImageUrl: string;
    },
  ): Promise<IdentityProfile> {
    let profile = await this.identityRepo.findOne({ where: { user: { id: user.id } } });
    // An identity an admin already VERIFIED is never overwritten by sending the
    // ID again (that used to drop the person back to "waiting", level 0, so every
    // form asked again). It stays as it is; the caller just refreshes.
    if (profile?.status === IdentityVerificationStatus.VERIFIED) return profile;
    const previousStatus = profile?.status || IdentityVerificationStatus.NOT_SUBMITTED;

    const normalizedData = { ...data, dateOfBirth: normalizeDateOfBirth(data.dateOfBirth) };\n    const result = await this.provider.submit(normalizedData);

    if (!profile) {
      profile = this.identityRepo.create({ user });
    }
    profile.legalName = data.legalName;
    profile.dateOfBirth = normalizedData.dateOfBirth;
    profile.idType = data.idType;
    profile.idNumber = data.idNumber;
    profile.idDocumentImageUrl = data.idDocumentImageUrl;
    profile.status = result.status;
    profile.rejectionReason = null;

    try {
      profile = await this.identityRepo.save(profile);
    } catch (err: any) {
      // Postgres unique_violation on idNumber — never reveal which
      // account already holds it (spec section 9).
      if (err?.code === '23505') {
        throw new ConflictException(
          'This identity is already linked to another account. If this is your identity, use account recovery.',
        );
      }
      throw err;
    }

    await this.auditRepo.save(
      this.auditRepo.create({
        user,
        verificationType: 'identity',
        previousStatus,
        newStatus: profile.status,
        reviewedBy: null,
        reason: null,
      }),
    );

    return profile;
  }

  async review(
    profileId: number,
    admin: User,
    approve: boolean,
    reason?: string,
  ): Promise<IdentityProfile> {
    const profile = await this.identityRepo.findOne({
      where: { id: profileId },
      relations: { user: true },
    });
    if (!profile) throw new ConflictException('Identity submission not found');

    const previousStatus = profile.status;
    profile.status = approve
      ? IdentityVerificationStatus.VERIFIED
      : IdentityVerificationStatus.REJECTED;
    profile.rejectionReason = approve ? null : reason || null;
    profile.reviewedBy = admin.id;
    profile.reviewedAt = new Date();
    const saved = await this.identityRepo.save(profile);

    await this.auditRepo.save(
      this.auditRepo.create({
        user: profile.user,
        verificationType: 'identity',
        previousStatus,
        newStatus: saved.status,
        reviewedBy: admin.id,
        reason: reason || null,
      }),
    );

    return saved;
  }

  /**
   * Admin marks a person's ID as checked without a document (owner 2026-11-09, chosen for the
   * sellers who asked to sell before the ID gate). The caller decides eligibility. Recorded in the
   * verification audit and as an IDENTITY activity event, with the admin and the reason.
   */
  async adminMarkChecked(userId: number, admin: User, reason: string, context: Record<string, unknown> = {}): Promise<IdentityProfile> {
    const why = String(reason || '').trim();
    if (why.length < 3) throw new ConflictException('Andika sababu (angalau herufi 3).');
    let profile = await this.identityRepo.findOne({ where: { user: { id: userId } }, relations: { user: true } });
    if (profile?.status === IdentityVerificationStatus.VERIFIED) return profile;
    const previousStatus = profile?.status || IdentityVerificationStatus.NOT_SUBMITTED;
    if (!profile) profile = this.identityRepo.create({ user: { id: userId } as User });
    profile.status = IdentityVerificationStatus.VERIFIED;
    profile.rejectionReason = null;
    profile.reviewedBy = admin.id;
    profile.reviewedAt = new Date();
    const saved = await this.identityRepo.save(profile);
    await this.auditRepo.save(this.auditRepo.create({
      user: { id: userId } as User,
      verificationType: 'identity',
      previousStatus,
      newStatus: IdentityVerificationStatus.VERIFIED,
      reviewedBy: admin.id,
      reason: `Admin marked ID as checked without a document: ${why}`,
    }));
    try {
      void this.activityEvents.record({
        eventType: 'IDENTITY_MARKED_CHECKED_BY_ADMIN',
        category: ActivityCategory.IDENTITY,
        severity: 'warning',
        actorId: admin.id,
        relatedUserId: userId,
        targetType: 'identity_profile',
        targetId: saved.id,
        metadata: { reason: why, previousStatus, ...context },
      } as any);
    } catch { /* the audit row above is the record */ }
    return saved;
  }

  async getPending(): Promise<IdentityProfile[]> {
    return this.identityRepo.find({
      where: { status: IdentityVerificationStatus.PENDING },
      order: { createdAt: 'ASC' } as any,
    });
  }

  async getAll(): Promise<IdentityProfile[]> {
    return this.identityRepo.find({ order: { createdAt: 'DESC' } as any });
  }

  // ── Business verification (Phase 2) ────────────────────────────────────

  async submitBusinessDocuments(
    sellerProfile: SellerProfile,
    data: {
      tinNumber?: string;
      businessLicenseNumber?: string;
      documents: { type: 'brela' | 'tin' | 'license' | 'other'; url: string }[];
    },
  ): Promise<void> {
    const previousStatus = sellerProfile.businessDocumentsStatus || IdentityVerificationStatus.NOT_SUBMITTED;

    sellerProfile.tinNumber = data.tinNumber || sellerProfile.tinNumber;
    sellerProfile.businessLicenseNumber =
      data.businessLicenseNumber || sellerProfile.businessLicenseNumber;
    sellerProfile.businessDocumentsStatus = IdentityVerificationStatus.PENDING;
    await this.sellerProfileRepo.save(sellerProfile);

    if (data.documents?.length) {
      await this.businessDocRepo.save(
        data.documents.map((d) =>
          this.businessDocRepo.create({
            sellerProfile,
            documentType: d.type,
            url: d.url,
          }),
        ),
      );
    }

    await this.auditRepo.save(
      this.auditRepo.create({
        user: sellerProfile.user,
        verificationType: 'business',
        previousStatus,
        newStatus: IdentityVerificationStatus.PENDING,
        reviewedBy: null,
        reason: null,
      }),
    );
  }

  async reviewBusinessDocuments(
    sellerProfileId: number,
    admin: User,
    approve: boolean,
    reason?: string,
  ): Promise<SellerProfile> {
    const sellerProfile = await this.sellerProfileRepo.findOne({
      where: { id: sellerProfileId },
      relations: { user: true },
    });
    if (!sellerProfile) throw new ConflictException('Seller profile not found');

    const previousStatus = sellerProfile.businessDocumentsStatus;
    sellerProfile.businessDocumentsStatus = approve
      ? IdentityVerificationStatus.VERIFIED
      : IdentityVerificationStatus.REJECTED;
    if (approve) {
      // Keeps every existing consumer of verificationTier (admin badges,
      // public seller API responses) accurate — it's a synced display
      // value now, not what getLevel() actually gates on.
      sellerProfile.verificationTier = SellerVerificationTier.VERIFIED_BUSINESS;
    }
    const saved = await this.sellerProfileRepo.save(sellerProfile);

    await this.auditRepo.save(
      this.auditRepo.create({
        user: sellerProfile.user,
        verificationType: 'business',
        previousStatus,
        newStatus: saved.businessDocumentsStatus,
        reviewedBy: admin.id,
        reason: reason || null,
      }),
    );

    return saved;
  }

  async getBusinessDocuments(sellerProfileId: number): Promise<BusinessDocument[]> {
    return this.businessDocRepo.find({
      where: { sellerProfile: { id: sellerProfileId } },
      order: { createdAt: 'ASC' } as any,
    });
  }

  async getPendingBusinessReviews(): Promise<SellerProfile[]> {
    return this.sellerProfileRepo.find({
      where: { businessDocumentsStatus: IdentityVerificationStatus.PENDING },
      order: { updatedAt: 'ASC' } as any,
    });
  }

  async getAllBusinessReviews(): Promise<SellerProfile[]> {
    return this.sellerProfileRepo.find({
      where: { sellerType: 'business' } as any,
      order: { updatedAt: 'DESC' } as any,
    });
  }

  // ── Referral program (Phase 4) ─────────────────────────────────────────

  async resolveReferralCode(code: string): Promise<SuperAgent | null> {
    if (!code) return null;
    return this.superAgentRepo.findOne({
      // A training office's referral code never earns a referral.
      where: { referralCode: code, status: SuperAgentStatus.ACTIVE, isTrainingOffice: false },
    });
  }

  // Called at registration only, when a valid referral code was used. The
  // Referral row's unique index on referredUser means this can only ever
  // succeed once per person — best-effort so a race/duplicate never blocks
  // registration itself.
  async recordReferralRegistration(
    referrer: SuperAgent,
    referredUser: User,
  ): Promise<void> {
    try {
      await this.referralRepo.save(
        this.referralRepo.create({
          referrerSuperAgent: referrer,
          referredUser,
          referralCodeUsed: referrer.referralCode || '',
          status: ReferralStatus.REGISTERED,
        }),
      );
    } catch {
      // Unique-violation or similar — never block registration over this.
    }
  }

  async generateReferralCodeIfMissing(superAgent: SuperAgent): Promise<void> {
    if (superAgent.referralCode) return;
    superAgent.referralCode = `KTX-SA-${superAgent.id}`;
    await this.superAgentRepo.save(superAgent);
  }

  // Called from SuperAgentsService.approve() right after a Super Agent
  // application goes ACTIVE — the real end of the qualification pipeline
  // (register -> identity verified -> apply -> approved -> active), all of
  // which already existed as separate steps before this phase; this is
  // just the hook at the last one. Best-effort/non-fatal: a referral
  // processing failure must never block the agent's own approval.
  async processReferralQualification(superAgent: SuperAgent): Promise<void> {
    try {
      const referredUserId = superAgent.user?.id;
      if (!referredUserId) return;
      const referredBySuperAgentId = superAgent.user.referredBySuperAgentId;
      if (!referredBySuperAgentId) return;

      const existing = await this.referralRepo.findOne({
        where: { referredUser: { id: referredUserId } },
      });
      if (!existing || existing.status !== ReferralStatus.REGISTERED) return;

      const referrerSuperAgent = await this.superAgentRepo.findOne({
        where: { id: referredBySuperAgentId },
      });
      if (!referrerSuperAgent) return;

      const [referredIdentity, referrerIdentity] = await Promise.all([
        this.getIdentityProfile(referredUserId),
        this.getIdentityProfile(referrerSuperAgent.user.id),
      ]);

      // Real money-equivalent value is granted here, so require an actual
      // admin-verified identity, matching the Level-1 requirement.
      if (referredIdentity?.status !== IdentityVerificationStatus.VERIFIED) {
        return;
      }

      const isSelfReferral =
        !!referredIdentity.idNumber &&
        referredIdentity.idNumber === referrerIdentity?.idNumber;

      await this.referralRepo.manager.transaction(async (manager) => {
        const referralRepo = manager.getRepository(Referral);
        const rewardRepo = manager.getRepository(ReferralReward);
        const agentRepo = manager.getRepository(SuperAgent);

        if (isSelfReferral) {
          existing.status = ReferralStatus.REJECTED_FRAUD;
          await referralRepo.save(existing);
          return;
        }

        existing.status = ReferralStatus.QUALIFIED;
        existing.qualifiedAt = new Date();
        await referralRepo.save(existing);

        await rewardRepo.save(
          rewardRepo.create({
            referral: existing,
            superAgent: referrerSuperAgent,
            freeOrdersGranted: 10,
          }),
        );

        await agentRepo.update(referrerSuperAgent.id, {
          freeOrdersGranted: () => '"freeOrdersGranted" + 10',
        } as any);
      });

      this.activityEvents.record(
        isSelfReferral
          ? {
              eventType: 'REFERRAL_REJECTED_FRAUD',
              category: ActivityCategory.SECURITY,
              severity: 'warning',
              actorId: referredUserId,
              relatedUserId: referrerSuperAgent.user.id,
              targetType: 'super_agent',
              targetId: referrerSuperAgent.id,
            }
          : {
              eventType: 'REFERRAL_QUALIFIED',
              category: ActivityCategory.AGENT,
              actorId: referredUserId,
              relatedUserId: referrerSuperAgent.user.id,
              targetType: 'super_agent',
              targetId: referrerSuperAgent.id,
              metadata: { freeOrdersGranted: 10 },
            },
      );
    } catch (err: any) {
      console.error('processReferralQualification failed:', err?.message);
    }
  }

  async getMyReferrals(superAgentId: number): Promise<Referral[]> {
    return this.referralRepo.find({
      where: { referrerSuperAgent: { id: superAgentId } },
      order: { createdAt: 'DESC' } as any,
    });
  }

  async getAllReferrals(): Promise<Referral[]> {
    return this.referralRepo.find({ order: { createdAt: 'DESC' } as any });
  }
}
