import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { SmsService } from '../sms/sms.service';
import { assertBusinessWriteTarget } from './business-write-authority';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import {
  BusinessCapabilityApplication,
  BusinessCapabilityApplicationStatus,
} from './entities/business-capability-application.entity';
import { BusinessCapability, BusinessCapabilityCode, BusinessCapabilityStatus } from './entities/business-capability.entity';
import { Business, BusinessStatus } from './entities/business.entity';
import { OperationalWorkspace, OperationalWorkspaceStatus } from './entities/operational-workspace.entity';
import { BusinessMembership, BusinessMembershipRoleTemplate, BusinessMembershipStatus } from './entities/business-membership.entity';
import { WorkspaceAssignment, WorkspaceAssignmentStatus } from './entities/workspace-assignment.entity';
import { SellerProfile, SellerStatus, SellerVerificationTier } from '../seller/entities/seller-profile.entity';
import { TransportProvider, ProviderStatus, ProviderType } from '../transport/entities/transport-provider.entity';
import { SuperAgent, SuperAgentStatus } from '../super-agents/entities/super-agent.entity';
import { ServiceProvider, ServiceProviderStatus } from '../service-providers/entities/service-provider.entity';
import { User } from '../users/entities/user.entity';
import {
  AccountRole,
  AccountRoleStatus,
  AccountRoleType,
  RoleProfileType,
} from '../role-context/entities/account-role.entity';
import { VerificationService } from '../identity/verification.service';
import { Feature, SELLER_ID_GATE_STARTED_AT } from '../identity/verification.constants';
import { assertCapabilityOwnerVerified } from './capability-owner-identity';
import type { RoleContext } from '../role-context/role-context.types';
import { TzLocationService } from '../tz-location/tz-location.service';
import { assertBusinessSellingIdentity, evaluateBusinessSellingIdentity } from './business-selling-identity';

export interface ApplyCapabilityDto {
  // I2C: an identity HINT only -- rejected when it conflicts with the route/
  // canonical context, never used as authority.
  businessId?: number | string;
  // Deliberately the ONLY client-supplied field. Every identity-bearing
  // value (businessId, workspaceId, workspaceAssignmentId, accountRoleId,
  // userId, profileId, roleType, any status) is either taken from the
  // route + authenticated session or resolved server-side -- see
  // resolveOwnerWorkspaceContext(). applicationData is opaque, stored
  // verbatim on the BusinessCapabilityApplication row only, and never
  // interpreted as authority anywhere -- sanitizeApplicationData() still
  // strips any key that collides with a known authority field name as
  // defense in depth (Stage B2 mission §5). Stage B5B: a TRANSPORT
  // application reads applicationData.type (a ProviderType value) since
  // TransportProvider.type has no Business-level equivalent to derive it
  // from -- every other field on both new profile types is derived from
  // Business/OperationalWorkspace, never client-supplied.
  applicationData?: Record<string, unknown>;
  // Stage B5B: SUPER_AGENT is workspace-specific (one hub = one
  // workspace = one SuperAgent profile) -- the owner must name which
  // already-existing OperationalWorkspace this application targets.
  // Ignored for COMMERCE/TRANSPORT, which continue to resolve the
  // Business's default workspace exactly as before this stage.
  workspaceId?: number;
}

/** Stage B5B/B6B: capability codes this engine can process applications for. CARGO is deliberately excluded -- no AccountRoleType/profile exists for it (see organizational-capability.ts); it stays a pure entitlement label, never an acting persona applied for here. */
const APPLICABLE_CAPABILITY_CODES: ReadonlySet<BusinessCapabilityCode> = new Set([
  BusinessCapabilityCode.COMMERCE,
  BusinessCapabilityCode.TRANSPORT,
  BusinessCapabilityCode.SUPER_AGENT,
  BusinessCapabilityCode.SERVICE,
]);

/** Stage B5B: does this capability's application require the OWNER to name a specific, non-default workspace? Only SUPER_AGENT (one hub = one workspace) -- COMMERCE/TRANSPORT stay on the Business's default workspace, matching their own Business-wide profile cardinality (B5.0 contract). */
const WORKSPACE_SPECIFIC_CAPABILITY_CODES: ReadonlySet<BusinessCapabilityCode> = new Set([
  BusinessCapabilityCode.SUPER_AGENT,
]);

/** Stage B5B: the operational profile type each applicable capability code is paired with -- reused by revalidateApplicationChain's linkage check. */
const EXPECTED_PROFILE_TYPE_BY_CAPABILITY: Partial<Record<BusinessCapabilityCode, RoleProfileType>> = {
  [BusinessCapabilityCode.COMMERCE]: RoleProfileType.SELLER_PROFILE,
  [BusinessCapabilityCode.TRANSPORT]: RoleProfileType.TRANSPORT_PROVIDER,
  [BusinessCapabilityCode.SUPER_AGENT]: RoleProfileType.SUPER_AGENT,
  [BusinessCapabilityCode.SERVICE]: RoleProfileType.SERVICE_PROVIDER,
};

/** Stage B5B: the AccountRoleType each applicable capability code's approved role takes -- mirrors ORGANIZATIONAL_CAPABILITY_BY_ROLE's own mapping in the opposite direction (that map is role->capability; this one is capability->role, needed here since approve/reject start from the application's capabilityCode). */
const ROLE_TYPE_BY_CAPABILITY: Partial<Record<BusinessCapabilityCode, AccountRoleType>> = {
  [BusinessCapabilityCode.COMMERCE]: AccountRoleType.SELLER,
  [BusinessCapabilityCode.TRANSPORT]: AccountRoleType.TRANSPORT_PROVIDER,
  [BusinessCapabilityCode.SUPER_AGENT]: AccountRoleType.SUPER_AGENT,
  [BusinessCapabilityCode.SERVICE]: AccountRoleType.SERVICE_PROVIDER,
};

/**
 * Stage B7C: identity-verification gate per capability, enforced BEFORE any
 * organizational row is created -- preserves the exact same protection
 * legacy /seller/apply, /transport/register, and /super-agents/apply
 * already required, now for the Business-scoped generic-engine path too.
 * SERVICE is deliberately absent -- its verification policy is explicitly
 * out of scope for this stage (it had none before and gains none here).
 * This never marks the Business/applicant as publicly "verified"; it only
 * gates whether they may submit an application at all -- entitlement and
 * verification remain separate concepts, exactly as approveApplication()
 * already keeps them (see markProfileApproved's own doc comment).
 */
const VERIFICATION_FEATURE_BY_CAPABILITY: Partial<Record<BusinessCapabilityCode, Feature>> = {
  [BusinessCapabilityCode.COMMERCE]: Feature.CREATE_STORE,
  [BusinessCapabilityCode.TRANSPORT]: Feature.BECOME_TRANSPORTER,
  [BusinessCapabilityCode.SUPER_AGENT]: Feature.BECOME_SUPER_AGENT,
};

// The verified-owner rule for approval lives in ./capability-owner-identity
// (shared with capability reactivation); re-exported for existing callers.
export { OWNER_NOT_VERIFIED_MESSAGE } from './capability-owner-identity';

interface OwnerWorkspaceContext {
  businessId: number;
  workspaceId: number;
  workspaceAssignmentId: number;
}

const AUTHORITY_LIKE_KEYS = new Set([
  'businessId', 'workspaceId', 'workspaceAssignmentId', 'accountRoleId',
  'userId', 'requestedByUserId', 'profileId', 'roleType', 'status', 'capabilityStatus',
]);

// Business Capability Activation Stage B1/B2. Stage B1 built the pure
// persistence foundation (findPending/findLatest/validateNoPending). Stage
// B2 adds the first real submission orchestration: Business Owner -> Apply
// for COMMERCE -> BusinessCapabilityApplication PENDING + SellerProfile
// PENDING + exact workspace-bound Seller AccountRole PENDING, atomically,
// with ZERO BusinessCapability write -- entitlement is Stage B3's job.
// Swahili name of each capability, used in the approval SMS.
const APPROVAL_LABELS: Partial<Record<BusinessCapabilityCode, string>> = {
  [BusinessCapabilityCode.COMMERCE]: 'kuuza bidhaa',
  [BusinessCapabilityCode.SERVICE]: 'huduma',
  [BusinessCapabilityCode.SUPER_AGENT]: 'wakala/ofisi',
  [BusinessCapabilityCode.TRANSPORT]: 'usafirishaji',
  [BusinessCapabilityCode.CARGO]: 'mizigo',
};

@Injectable()
export class BusinessCapabilityApplicationService {
  constructor(
    @InjectRepository(BusinessCapabilityApplication)
    private readonly applicationRepo: Repository<BusinessCapabilityApplication>,
    @InjectRepository(BusinessCapability)
    private readonly capabilityRepo: Repository<BusinessCapability>,
    private readonly dataSource: DataSource,
    private readonly verification: VerificationService,
    private readonly tzLocation: TzLocationService,
    private readonly smsService: SmsService,
  ) {}

  private readonly logger = new Logger(BusinessCapabilityApplicationService.name);

  /** The one currently-live application for this workspace+capability, if any. */
  async findPending(
    workspaceId: number,
    capabilityCode: BusinessCapabilityCode,
  ): Promise<BusinessCapabilityApplication | null> {
    return this.applicationRepo.findOne({
      where: { workspaceId, capabilityCode, status: BusinessCapabilityApplicationStatus.PENDING },
    });
  }

  /** Most recent application of any status for this workspace+capability -- for tile-state precedence (Stage B discovery §22). */
  async findLatest(
    workspaceId: number,
    capabilityCode: BusinessCapabilityCode,
  ): Promise<BusinessCapabilityApplication | null> {
    return this.applicationRepo.findOne({
      where: { workspaceId, capabilityCode },
      order: { id: 'DESC' },
    });
  }

  /**
   * Throws if a PENDING application already exists for this workspace+
   * capability. Also enforced at the database level by
   * UQ_bca_workspace_code_pending (Migration 9) -- this is the
   * fast-fail, friendly-error path; the partial unique index is what
   * actually guarantees the invariant under concurrent submissions.
   */
  async validateNoPending(
    workspaceId: number,
    capabilityCode: BusinessCapabilityCode,
  ): Promise<void> {
    const existing = await this.findPending(workspaceId, capabilityCode);
    if (existing) {
      throw new ConflictException({
        code: 'CAPABILITY_APPLICATION_ALREADY_PENDING',
        message: 'CAPABILITY_APPLICATION_ALREADY_PENDING',
      });
    }
  }

  /** True only for a row whose status is still PENDING -- guards against Stage B1 mission §15's "casually treat APPROVED/REJECTED/CANCELLED as PENDING." */
  isPending(application: BusinessCapabilityApplication): boolean {
    return application.status === BusinessCapabilityApplicationStatus.PENDING;
  }

  private isLegacyWithoutId(r: { capabilityCode?: string; status?: string; submittedAt?: any; applicantIdentityStatus?: string | null }) {
    return r.capabilityCode === BusinessCapabilityCode.COMMERCE
      && r.status === BusinessCapabilityApplicationStatus.PENDING
      && r.submittedAt != null && new Date(r.submittedAt).getTime() < SELLER_ID_GATE_STARTED_AT.getTime()
      && r.applicantIdentityStatus !== 'verified';
  }

  /**
   * Owner 2026-11-09: sellers who asked to sell through their Business before the ID gate never
   * sent an ID, so they could not be approved. The admin marks the applicant's ID as checked
   * (recorded with the admin and the reason), then the normal approval runs, with every check.
   * Only for those: a Selling application, still pending, sent before the gate.
   */
  async approveLegacyWithoutId(applicationId: number, admin: User, reason: string) {
    const application = await this.applicationRepo.findOne({ where: { id: applicationId } });
    if (!application) throw new NotFoundException({ code: 'CAPABILITY_APPLICATION_NOT_FOUND', message: 'CAPABILITY_APPLICATION_NOT_FOUND' });
    const identity = await this.verification.getIdentityProfile(application.requestedByUserId);
    const legacy = this.isLegacyWithoutId({
      capabilityCode: application.capabilityCode, status: application.status, submittedAt: application.submittedAt,
      applicantIdentityStatus: identity?.status ?? 'not_submitted',
    });
    if (!legacy) {
      throw new BadRequestException({
        code: 'NOT_LEGACY_WITHOUT_ID',
        message: 'Hii ni kwa maombi ya kuuza yaliyotumwa kabla ya sharti la kitambulisho tu, na bado yanasubiri.',
      });
    }
    await this.verification.adminMarkChecked(application.requestedByUserId, admin, reason,
      { applicationId: application.id, businessId: application.businessId, path: 'legacy_seller_without_id' });
    return this.approveApplication(applicationId, admin);
  }

  // ══════════════════════════════════════════════════════════════════════
  // Business Capability Activation Stage B3 -- admin approval/rejection.
  // ══════════════════════════════════════════════════════════════════════

  /**
   * POST /admin/business-capability-applications/:id/approve. One
   * transaction: locks the application row (SELECT ... FOR UPDATE),
   * re-validates the ENTIRE organizational chain from persisted data (never
   * trusting anything decided at submission time), then activates
   * BusinessCapability + SellerProfile + AccountRole + Application together
   * or not at all. `admin` is only ever used for its own id
   * (reviewedByUserId/approvedByUserId) -- the application row is the sole
   * source of businessId/workspaceId/capabilityCode/profile/role identity.
   */
  async approveApplication(applicationId: number, admin: User, options: { verificationTier?: string } = {}) {
    // Admin's verification decision (Seller compatibility route): validated up front, then persisted
    // INSIDE this same transaction with the approval -- never a second, separate write.
    const verificationTier = options.verificationTier == null || options.verificationTier === ''
      ? undefined
      : options.verificationTier;
    if (verificationTier !== undefined && !(Object.values(SellerVerificationTier) as string[]).includes(verificationTier)) {
      throw new BadRequestException({ code: 'INVALID_VERIFICATION_TIER', message: 'INVALID_VERIFICATION_TIER' });
    }
    // Set only on the first real approval (not an idempotent retry), then used after commit to send the SMS.
    let freshly: { userId: number; capability: BusinessCapabilityCode } | null = null;
    const result = await this.dataSource.transaction(async (manager) => {
      const applicationRepo = manager.getRepository(BusinessCapabilityApplication);
      const application = await applicationRepo.findOne({
        where: { id: applicationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!application) {
        throw new NotFoundException({ code: 'CAPABILITY_APPLICATION_NOT_FOUND', message: 'CAPABILITY_APPLICATION_NOT_FOUND' });
      }

      if (application.status === BusinessCapabilityApplicationStatus.REJECTED) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_ALREADY_REJECTED', message: 'CAPABILITY_APPLICATION_ALREADY_REJECTED' });
      }
      if (application.status === BusinessCapabilityApplicationStatus.CANCELLED) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_CANCELLED', message: 'CAPABILITY_APPLICATION_CANCELLED' });
      }
      if (application.status === BusinessCapabilityApplicationStatus.APPROVED) {
        // Idempotent retry -- verify the three authoritative rows genuinely
        // still match this application rather than trusting the terminal
        // status alone (Stage B3 mission §17).
        const verified = await this.verifyIdempotentApproval(manager, application);
        // Authority is already granted and verified; only the SellerProfile-owned tier the admin
        // supplied is recorded, in this same transaction.
        if (verificationTier && application.capabilityCode === BusinessCapabilityCode.COMMERCE && application.operationalProfileId != null) {
          await manager.getRepository(SellerProfile).update(application.operationalProfileId, { verificationTier: verificationTier as SellerVerificationTier });
        }
        return verified;
      }
      // PENDING -- proceed with the real approval below.

      // Owner 2026-10-13: a store (COMMERCE) or an office (SUPER_AGENT)
      // approved through this route needs the applicant's ID VERIFIED, the
      // same rule as SellerService.approve() and SuperAgentsService.approve().
      // Checked before any write.
      await assertCapabilityOwnerVerified(this.verification, application.capabilityCode, application.requestedByUserId);

      const chain = await this.revalidateApplicationChain(manager, application);

      // Valid at application AND valid now: a Selling application whose
      // Business no longer has exactly one canonical CommerceProfile can never
      // be activated -- it fails here, before any write, with no guessing.
      if (application.capabilityCode === BusinessCapabilityCode.COMMERCE) {
        await assertBusinessSellingIdentity(manager, application.businessId, application.workspaceId);
      }

      // Stage B5B: profile lookup/linkage-check dispatches by capability
      // code (COMMERCE's own branch is byte-for-byte what this method
      // always did); the AccountRole lookup/linkage-check below stays ONE
      // shared code path, parameterized by the roleType/profileType the
      // dispatch just resolved -- AccountRole itself needed no B5B changes.
      const { profile, roleType, profileType } = await this.loadLinkedProfileForReview(manager, application);

      const accountRoleRepo = manager.getRepository(AccountRole);
      const role = await accountRoleRepo.findOne({
        where: { userId: application.requestedByUserId, roleType, workspaceAssignmentId: application.requestedByWorkspaceAssignmentId },
      });
      if (
        !role ||
        role.profileType !== profileType ||
        role.profileId !== application.operationalProfileId ||
        role.status !== AccountRoleStatus.PENDING
      ) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_LINKAGE_INVALID', message: 'CAPABILITY_APPLICATION_LINKAGE_INVALID' });
      }

      const capabilityRepo = manager.getRepository(BusinessCapability);
      const existingCapability = await capabilityRepo.findOne({
        where: { workspaceId: application.workspaceId, capabilityCode: application.capabilityCode },
      });
      if (existingCapability) {
        // Application is still PENDING -- a capability row of ANY status
        // already existing for this workspace+code is a genuine
        // inconsistency (B2's own precheck should have prevented this
        // application from ever being created while one existed). Never
        // silently reactivate/overwrite it here.
        throw new ConflictException({ code: 'CAPABILITY_APPROVAL_STATE_INCONSISTENT', message: 'CAPABILITY_APPROVAL_STATE_INCONSISTENT' });
      }

      const now = new Date();
      const capability = await capabilityRepo.save(capabilityRepo.create({
        workspaceId: application.workspaceId,
        capabilityCode: application.capabilityCode,
        status: BusinessCapabilityStatus.ACTIVE,
        approvedAt: now,
        approvedByUserId: admin.id,
      }));

      const approvedProfile = await this.markProfileApproved(manager, application.capabilityCode, profile.id, verificationTier as SellerVerificationTier | undefined);

      role.status = AccountRoleStatus.ACTIVE;
      role.approvedAt = now;
      role.approvedByUserId = admin.id;
      role.suspendedAt = null;
      role.suspendedByUserId = null;
      role.statusReason = null;
      role.contextVersion = role.contextVersion + 1;
      await accountRoleRepo.save(role);

      application.status = BusinessCapabilityApplicationStatus.APPROVED;
      application.reviewedAt = now;
      application.reviewedByUserId = admin.id;
      application.rejectionReason = null;
      await applicationRepo.save(application);

      // Stage B3 mission §16 (unchanged by B5B): the applicant's
      // operational role was PENDING (thus never switchable, thus never
      // had a live ActiveRoleSession) before this moment -- there is
      // nothing to revoke. No JWT is issued here; the user must
      // explicitly call /auth/switch-role themselves.
      freshly = { userId: application.requestedByUserId, capability: application.capabilityCode };
      return this.toApprovalResponse(application, profileType, approvedProfile, role, capability);
    });
    const approved = freshly as { userId: number; capability: BusinessCapabilityCode } | null;
    if (approved) await this.notifyApprovedByPhone(approved.userId, approved.capability);
    return result;
  }

  // Approval SMS (owner-approved design, 2026-11-28): one plain SMS per first approval, with a next step.
  // Sent after commit; a failure is logged and never changes the approval.
  private async notifyApprovedByPhone(userId: number, capability: BusinessCapabilityCode): Promise<void> {
    try {
      const user = await this.dataSource.getRepository(User).findOne({ where: { id: userId } });
      if (!user?.phone) return;
      const label = APPROVAL_LABELS[capability] || 'biashara';
      await this.smsService.sendSms(
        user.phone,
        `Kentexa: Ombi lako la ${label} limekubaliwa. Ingia sasa, weka chapisho lako la kwanza ili wateja wakupate.`,
      );
    } catch (err) {
      this.logger.warn(`Approval SMS not sent for user ${userId}: ${String((err as Error)?.message || err)}`);
    }
  }

  /**
   * POST /admin/business-capability-applications/:id/reject. One
   * transaction, mirrors approveApplication()'s locking/idempotency
   * discipline but never creates a BusinessCapability.
   */
  async rejectApplication(applicationId: number, admin: User, rejectionReason: string) {
    const reason = (rejectionReason ?? '').trim();
    if (reason.length < 3 || reason.length > 1000) {
      // Input validation, not an application-state problem -- deliberately
      // its own code rather than reusing CAPABILITY_APPLICATION_LINKAGE_INVALID
      // (which means "the application's own persisted chain is broken",
      // a completely different failure class).
      throw new BadRequestException({ code: 'REJECTION_REASON_REQUIRED', message: 'REJECTION_REASON_REQUIRED' });
    }

    return this.dataSource.transaction(async (manager) => {
      const applicationRepo = manager.getRepository(BusinessCapabilityApplication);
      const application = await applicationRepo.findOne({
        where: { id: applicationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!application) {
        throw new NotFoundException({ code: 'CAPABILITY_APPLICATION_NOT_FOUND', message: 'CAPABILITY_APPLICATION_NOT_FOUND' });
      }

      if (application.status === BusinessCapabilityApplicationStatus.APPROVED) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_ALREADY_APPROVED', message: 'CAPABILITY_APPLICATION_ALREADY_APPROVED' });
      }
      if (application.status === BusinessCapabilityApplicationStatus.CANCELLED) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_CANCELLED', message: 'CAPABILITY_APPLICATION_CANCELLED' });
      }
      if (application.status === BusinessCapabilityApplicationStatus.REJECTED) {
        return this.verifyIdempotentRejection(manager, application);
      }
      // PENDING -- proceed with the real rejection below.

      const { profile, roleType, profileType } = await this.loadLinkedProfileForReview(manager, application);

      const accountRoleRepo = manager.getRepository(AccountRole);
      const role = await accountRoleRepo.findOne({
        where: { userId: application.requestedByUserId, roleType, workspaceAssignmentId: application.requestedByWorkspaceAssignmentId },
      });
      if (
        !role ||
        role.profileType !== profileType ||
        role.profileId !== application.operationalProfileId ||
        role.status !== AccountRoleStatus.PENDING
      ) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_LINKAGE_INVALID', message: 'CAPABILITY_APPLICATION_LINKAGE_INVALID' });
      }

      // §19 step 4: rejection must never coexist with a granted entitlement
      // -- a PENDING application should never have one, but check
      // defensively rather than assume.
      const capabilityRepo = manager.getRepository(BusinessCapability);
      const existingCapability = await capabilityRepo.findOne({
        where: { workspaceId: application.workspaceId, capabilityCode: application.capabilityCode },
      });
      if (existingCapability && existingCapability.status === BusinessCapabilityStatus.ACTIVE) {
        throw new ConflictException({ code: 'CAPABILITY_REJECTION_STATE_INCONSISTENT', message: 'CAPABILITY_REJECTION_STATE_INCONSISTENT' });
      }

      const rejectedProfile = await this.markProfileRejected(manager, application.capabilityCode, profile.id, reason);

      role.status = AccountRoleStatus.REJECTED;
      role.statusReason = reason;
      role.contextVersion = role.contextVersion + 1;
      await accountRoleRepo.save(role);

      const now = new Date();
      application.status = BusinessCapabilityApplicationStatus.REJECTED;
      application.reviewedAt = now;
      application.reviewedByUserId = admin.id;
      application.rejectionReason = reason;
      await applicationRepo.save(application);

      return this.toRejectionResponse(application, profileType, rejectedProfile, role);
    });
  }

  /**
   * GET /admin/business-capability-applications. Platform-admin authority
   * (enforced by the controller's guards, not here) -- returns sanitized
   * review information only, never raw entities (no password hashes, no
   * session metadata).
   */
  async listForAdmin(statusParam?: string) {
    const status = statusParam || BusinessCapabilityApplicationStatus.PENDING;
    if (!(Object.values(BusinessCapabilityApplicationStatus) as string[]).includes(status)) {
      throw new BadRequestException({ code: 'CAPABILITY_APPLICATION_NOT_FOUND', message: 'INVALID_STATUS_FILTER' });
    }
    // Stage B5B: resolves profile status across all three applicable
    // profile tables (never just seller_profile) -- exactly one of the
    // three LEFT JOINs matches per row, discriminated by the application's
    // own operationalProfileType, the same polymorphic-by-two-plain-
    // columns convention the application entity already documents.
    // B7C: applicationData is now selected and returned -- an admin
    // reviewing a TRANSPORT application needs to see the applicant's
    // chosen vehicle `type`, and a SUPER_AGENT application needs to see
    // the requested `city`, neither of which was visible from this list
    // before. applicationData is opaque client-supplied jsonb (type/city
    // strings only, per sanitizeApplicationData()'s own authority-key
    // stripping) -- never a User/financial field, so no sensitive-field
    // exposure risk is introduced by including it verbatim. rejectionReason
    // is included too (mirrors listForBusiness()'s own convention: only
    // populated when the row is actually REJECTED, else null).
    const rows = await this.dataSource.query(
      `
      SELECT a.id, a."capabilityCode", a.status, a."submittedAt", a."reviewedAt",
             a."rejectionReason", a."applicationData",
             a."operationalProfileType", a."operationalProfileId",
             b.id AS "businessId", COALESCE(b."tradingName", b."legalName") AS "businessName",
             b."businessVerificationStatus", b.status AS "businessStatus",
             w.id AS "workspaceId", w.name AS "workspaceName", w.status AS "workspaceStatus",
             u.id AS "applicantUserId", u.name AS "applicantName", u.phone AS "applicantPhone",
             COALESCE(sp.status::text, tp.status::text, sa.status::text, svp.status::text) AS "profileStatus"
      FROM business_capability_application a
      JOIN business b ON b.id = a."businessId"
      JOIN operational_workspace w ON w.id = a."workspaceId"
      JOIN "user" u ON u.id = a."requestedByUserId"
      LEFT JOIN seller_profile sp ON sp.id = a."operationalProfileId" AND a."operationalProfileType" = 'seller_profile'
      LEFT JOIN transport_provider tp ON tp.id = a."operationalProfileId" AND a."operationalProfileType" = 'transport_provider'
      LEFT JOIN super_agent sa ON sa.id = a."operationalProfileId" AND a."operationalProfileType" = 'super_agent'
      LEFT JOIN service_provider svp ON svp.id = a."operationalProfileId" AND a."operationalProfileType" = 'service_provider'
      WHERE a.status = $1
      ORDER BY a."submittedAt" ASC
      `,
      [status],
    );

    // Each applicant's ID status (the admin's "mark ID as checked", owner 2026-11-09). Read apart:
    // a database without identity_profile (tests) still lists the applications.
    const userIds = [...new Set(rows.map((r: any) => Number(r.applicantUserId)).filter((n) => n > 0))];
    const ids: any[] = userIds.length
      ? await this.dataSource.query(`SELECT "userId", status::text AS status FROM identity_profile WHERE "userId" = ANY($1::int[])`, [userIds]).catch(() => [])
      : [];
    const idStatus = new Map(ids.map((x) => [Number(x.userId), String(x.status)]));
    for (const r of rows) r.applicantIdentityStatus = idStatus.get(Number(r.applicantUserId)) ?? 'not_submitted';

    return rows.map((r: any) => ({
      application: {
        id: r.id, capabilityCode: r.capabilityCode, status: r.status,
        submittedAt: r.submittedAt, reviewedAt: r.reviewedAt,
        rejectionReason: r.status === BusinessCapabilityApplicationStatus.REJECTED ? r.rejectionReason : null,
        applicationData: r.applicationData ?? null,
      },
      business: { id: r.businessId, name: r.businessName, verificationStatus: r.businessVerificationStatus, status: r.businessStatus },
      workspace: { id: r.workspaceId, name: r.workspaceName, status: r.workspaceStatus },
      applicant: { userId: r.applicantUserId, name: r.applicantName, phone: r.applicantPhone, identityStatus: r.applicantIdentityStatus ?? null },
      // A seller who asked before the ID gate and has no checked ID: the admin may mark it checked.
      legacyWithoutId: this.isLegacyWithoutId(r),
      operationalProfile: { type: r.operationalProfileType, id: r.operationalProfileId, status: r.profileStatus },
    }));
  }

  /**
   * GET /business/:businessId/capability-applications. Membership-scoped --
   * never trusts requestedByUserId as the read boundary (Stage B3 mission
   * §27/§28): any user with an ACTIVE BusinessMembership on this exact
   * Business may read its application history, not just the applicant.
   */
  async listForBusiness(businessId: number, user: User) {
    const membership = await this.dataSource.query(
      `SELECT 1 FROM business_membership WHERE "businessId" = $1 AND "userId" = $2 AND status = 'active'`,
      [businessId, user.id],
    );
    if (!membership.length) {
      throw new ForbiddenException({ code: 'BUSINESS_MEMBERSHIP_REQUIRED', message: 'BUSINESS_MEMBERSHIP_REQUIRED' });
    }

    const rows = await this.dataSource.query(
      `
      SELECT a.id, a."capabilityCode", a.status, a."submittedAt", a."reviewedAt", a."rejectionReason",
             a."workspaceId", a."operationalProfileType",
             COALESCE(sp.status::text, tp.status::text, sa.status::text, svp.status::text) AS "profileStatus"
      FROM business_capability_application a
      LEFT JOIN seller_profile sp ON sp.id = a."operationalProfileId" AND a."operationalProfileType" = 'seller_profile'
      LEFT JOIN transport_provider tp ON tp.id = a."operationalProfileId" AND a."operationalProfileType" = 'transport_provider'
      LEFT JOIN super_agent sa ON sa.id = a."operationalProfileId" AND a."operationalProfileType" = 'super_agent'
      LEFT JOIN service_provider svp ON svp.id = a."operationalProfileId" AND a."operationalProfileType" = 'service_provider'
      WHERE a."businessId" = $1
      ORDER BY a.id DESC
      `,
      [businessId],
    );

    return rows.map((r: any) => ({
      application: {
        id: r.id, capabilityCode: r.capabilityCode, status: r.status,
        submittedAt: r.submittedAt, reviewedAt: r.reviewedAt,
        rejectionReason: r.status === BusinessCapabilityApplicationStatus.REJECTED ? r.rejectionReason : null,
      },
      workspace: { id: r.workspaceId },
      operationalProfile: { type: r.operationalProfileType, status: r.profileStatus },
    }));
  }

  /**
   * Stage B3 mission §8. Re-derives the entire organizational chain from
   * the APPLICATION's own already-stored ids -- never re-resolves "the
   * current default workspace" the way B2's apply-time resolver does, since
   * approval must validate the EXACT chain the application was submitted
   * against, not whatever happens to be current. Fails closed on any broken
   * or mismatched link.
   */
  private async revalidateApplicationChain(manager: EntityManager, application: BusinessCapabilityApplication) {
    const business = await manager.getRepository(Business).findOne({ where: { id: application.businessId } });
    if (!business || business.status !== BusinessStatus.ACTIVE) {
      throw new ConflictException({ code: 'BUSINESS_WORKSPACE_INACTIVE', message: 'BUSINESS_WORKSPACE_INACTIVE' });
    }

    const workspace = await manager.getRepository(OperationalWorkspace).findOne({ where: { id: application.workspaceId } });
    if (!workspace || workspace.businessId !== application.businessId || workspace.status !== OperationalWorkspaceStatus.ACTIVE) {
      throw new ConflictException({ code: 'BUSINESS_WORKSPACE_INACTIVE', message: 'BUSINESS_WORKSPACE_INACTIVE' });
    }

    const assignment = await manager.getRepository(WorkspaceAssignment).findOne({ where: { id: application.requestedByWorkspaceAssignmentId } });
    if (!assignment || assignment.workspaceId !== application.workspaceId || assignment.status !== WorkspaceAssignmentStatus.ACTIVE) {
      throw new ConflictException({ code: 'CAPABILITY_APPLICATION_LINKAGE_INVALID', message: 'CAPABILITY_APPLICATION_LINKAGE_INVALID' });
    }

    const membership = await manager.getRepository(BusinessMembership).findOne({ where: { id: assignment.businessMembershipId } });
    if (
      !membership ||
      membership.businessId !== application.businessId ||
      membership.userId !== application.requestedByUserId ||
      membership.status !== BusinessMembershipStatus.ACTIVE ||
      membership.roleTemplate !== BusinessMembershipRoleTemplate.OWNER
    ) {
      throw new ConflictException({ code: 'BUSINESS_OWNER_NO_LONGER_ACTIVE', message: 'BUSINESS_OWNER_NO_LONGER_ACTIVE' });
    }

    // Stage B5B: COMMERCE/TRANSPORT/SUPER_AGENT are all applicable now
    // (CARGO stays excluded -- no AccountRoleType/profile mapping exists
    // for it); each must be paired with its own expected profileType,
    // never a mismatched one.
    if (!APPLICABLE_CAPABILITY_CODES.has(application.capabilityCode)) {
      throw new ConflictException({ code: 'CAPABILITY_NOT_SUPPORTED', message: 'CAPABILITY_NOT_SUPPORTED' });
    }
    const expectedProfileType = EXPECTED_PROFILE_TYPE_BY_CAPABILITY[application.capabilityCode];
    if (application.operationalProfileType !== expectedProfileType || application.operationalProfileId == null) {
      throw new ConflictException({ code: 'CAPABILITY_APPLICATION_LINKAGE_INVALID', message: 'CAPABILITY_APPLICATION_LINKAGE_INVALID' });
    }

    return { business, workspace, assignment, membership };
  }

  /**
   * Stage B5B: loads and linkage-checks the application's operational
   * profile, dispatched by capabilityCode -- COMMERCE's own branch is the
   * exact check this method always ran (SellerProfile.businessId +
   * .userId + PENDING); TRANSPORT checks businessId + PENDING only
   * (TransportProvider.userId stays null for an organizationally-created
   * row, see resolveTransportProviderProfile -- comparing it to
   * requestedByUserId would wrongly reject every real application);
   * SUPER_AGENT checks workspaceId (never businessId -- that column
   * doesn't exist on SuperAgent) + userId + PENDING. Returns the
   * roleType/profileType the caller's own (unchanged) AccountRole
   * lookup/linkage-check needs next.
   */
  private async loadLinkedProfileForReview(
    manager: EntityManager,
    application: BusinessCapabilityApplication,
  ): Promise<{ profile: { id: number; status: string }; roleType: AccountRoleType; profileType: RoleProfileType }> {
    const roleType = ROLE_TYPE_BY_CAPABILITY[application.capabilityCode];
    const profileType = EXPECTED_PROFILE_TYPE_BY_CAPABILITY[application.capabilityCode];
    if (!roleType || !profileType) {
      throw new ConflictException({ code: 'CAPABILITY_NOT_SUPPORTED', message: 'CAPABILITY_NOT_SUPPORTED' });
    }

    if (application.capabilityCode === BusinessCapabilityCode.COMMERCE) {
      const profile = await manager.getRepository(SellerProfile).findOne({ where: { id: application.operationalProfileId ?? -1 } });
      if (!profile || profile.businessId !== application.businessId || profile.userId !== application.requestedByUserId || profile.status !== SellerStatus.PENDING) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_LINKAGE_INVALID', message: 'CAPABILITY_APPLICATION_LINKAGE_INVALID' });
      }
      return { profile: { id: profile.id, status: profile.status }, roleType, profileType };
    }

    if (application.capabilityCode === BusinessCapabilityCode.TRANSPORT) {
      const profile = await manager.getRepository(TransportProvider).findOne({ where: { id: application.operationalProfileId ?? -1 } });
      if (!profile || profile.businessId !== application.businessId || profile.status !== ProviderStatus.PENDING) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_LINKAGE_INVALID', message: 'CAPABILITY_APPLICATION_LINKAGE_INVALID' });
      }
      return { profile: { id: profile.id, status: profile.status }, roleType, profileType };
    }

    if (application.capabilityCode === BusinessCapabilityCode.SUPER_AGENT) {
      const profile = await manager.getRepository(SuperAgent).findOne({ where: { id: application.operationalProfileId ?? -1 } });
      if (!profile || profile.workspaceId !== application.workspaceId || profile.userId !== application.requestedByUserId || profile.status !== SuperAgentStatus.PENDING) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_LINKAGE_INVALID', message: 'CAPABILITY_APPLICATION_LINKAGE_INVALID' });
      }
      return { profile: { id: profile.id, status: profile.status }, roleType, profileType };
    }

    // SERVICE (Stage B6B) -- ServiceProvider.user/userId is a required
    // field (never null, unlike TransportProvider's Business-bound
    // exception), so this checks businessId AND userId together, exactly
    // like COMMERCE's own SellerProfile check.
    const profile = await manager.getRepository(ServiceProvider).findOne({ where: { id: application.operationalProfileId ?? -1 } });
    if (!profile || profile.businessId !== application.businessId || profile.userId !== application.requestedByUserId || profile.status !== ServiceProviderStatus.PENDING) {
      throw new ConflictException({ code: 'CAPABILITY_APPLICATION_LINKAGE_INVALID', message: 'CAPABILITY_APPLICATION_LINKAGE_INVALID' });
    }
    return { profile: { id: profile.id, status: profile.status }, roleType, profileType };
  }

  /** Stage B5B: mutates the linked profile to its capability-specific "approved" state and saves it. COMMERCE's branch is the exact mutation this method's logic always performed inline. */
  private async markProfileApproved(
    manager: EntityManager,
    capabilityCode: BusinessCapabilityCode,
    profileId: number,
    verificationTier?: SellerVerificationTier,
  ): Promise<{ id: number; status: string }> {
    if (capabilityCode === BusinessCapabilityCode.COMMERCE) {
      const repo = manager.getRepository(SellerProfile);
      const profile = (await repo.findOne({ where: { id: profileId } }))!;
      profile.status = SellerStatus.APPROVED;
      if (verificationTier) profile.verificationTier = verificationTier;
      profile.rejectionReason = null;
      await repo.save(profile);
      return { id: profile.id, status: profile.status };
    }
    if (capabilityCode === BusinessCapabilityCode.TRANSPORT) {
      const repo = manager.getRepository(TransportProvider);
      const profile = (await repo.findOne({ where: { id: profileId } }))!;
      profile.status = ProviderStatus.VERIFIED;
      profile.verifiedAt = new Date();
      profile.rejectionReason = null;
      await repo.save(profile);
      return { id: profile.id, status: profile.status };
    }
    if (capabilityCode === BusinessCapabilityCode.SUPER_AGENT) {
      const repo = manager.getRepository(SuperAgent);
      const profile = (await repo.findOne({ where: { id: profileId } }))!;
      profile.status = SuperAgentStatus.ACTIVE;
      profile.rejectionReason = null;
      await repo.save(profile);
      return { id: profile.id, status: profile.status };
    }
    // SERVICE (Stage B6B). Deliberately does NOT touch verifiedAt or any
    // verification-equivalent field -- capability entitlement ("this
    // Business may offer services") and verification ("Kentexa has
    // verified this provider") are separate concepts per this stage's own
    // explicit product decision; only status flips to APPROVED here.
    const repo = manager.getRepository(ServiceProvider);
    const profile = (await repo.findOne({ where: { id: profileId } }))!;
    profile.status = ServiceProviderStatus.APPROVED;
    profile.rejectionReason = null;
    await repo.save(profile);
    return { id: profile.id, status: profile.status };
  }

  /**
   * Stage B5B: mutates the linked profile to its capability-specific
   * "rejected" state and saves it. SUPER_AGENT is the one deliberate
   * exception: SuperAgentStatus has no REJECTED value (see that entity's
   * own enum) -- the row stays PENDING with rejectionReason recorded
   * rather than inventing a new status value this stage was never asked
   * to add.
   */
  private async markProfileRejected(
    manager: EntityManager,
    capabilityCode: BusinessCapabilityCode,
    profileId: number,
    reason: string,
  ): Promise<{ id: number; status: string }> {
    if (capabilityCode === BusinessCapabilityCode.COMMERCE) {
      const repo = manager.getRepository(SellerProfile);
      const profile = (await repo.findOne({ where: { id: profileId } }))!;
      profile.status = SellerStatus.REJECTED;
      profile.rejectionReason = reason;
      await repo.save(profile);
      return { id: profile.id, status: profile.status };
    }
    if (capabilityCode === BusinessCapabilityCode.TRANSPORT) {
      const repo = manager.getRepository(TransportProvider);
      const profile = (await repo.findOne({ where: { id: profileId } }))!;
      profile.status = ProviderStatus.REJECTED;
      profile.rejectionReason = reason;
      await repo.save(profile);
      return { id: profile.id, status: profile.status };
    }
    if (capabilityCode === BusinessCapabilityCode.SUPER_AGENT) {
      // Stays PENDING; see this method's own doc comment.
      const repo = manager.getRepository(SuperAgent);
      const profile = (await repo.findOne({ where: { id: profileId } }))!;
      profile.rejectionReason = reason;
      await repo.save(profile);
      return { id: profile.id, status: profile.status };
    }
    // SERVICE (Stage B6B) -- ServiceProviderStatus has a real REJECTED
    // value, so this mirrors COMMERCE exactly, not SUPER_AGENT's exception.
    const repo = manager.getRepository(ServiceProvider);
    const profile = (await repo.findOne({ where: { id: profileId } }))!;
    profile.status = ServiceProviderStatus.REJECTED;
    profile.rejectionReason = reason;
    await repo.save(profile);
    return { id: profile.id, status: profile.status };
  }

  /** Stage B5B: loads the current profile row for an already-terminal application, dispatched by capabilityCode, without any linkage re-validation (idempotency checks only care whether the three authoritative rows are self-consistent right now). */
  private async loadProfileForIdempotencyCheck(
    manager: EntityManager,
    application: BusinessCapabilityApplication,
  ): Promise<{ id: number; status: string; rejectionReason: string | null } | null> {
    const id = application.operationalProfileId ?? -1;
    if (application.capabilityCode === BusinessCapabilityCode.COMMERCE) {
      const p = await manager.getRepository(SellerProfile).findOne({ where: { id } });
      return p ? { id: p.id, status: p.status, rejectionReason: p.rejectionReason } : null;
    }
    if (application.capabilityCode === BusinessCapabilityCode.TRANSPORT) {
      const p = await manager.getRepository(TransportProvider).findOne({ where: { id } });
      return p ? { id: p.id, status: p.status, rejectionReason: p.rejectionReason } : null;
    }
    if (application.capabilityCode === BusinessCapabilityCode.SUPER_AGENT) {
      const p = await manager.getRepository(SuperAgent).findOne({ where: { id } });
      return p ? { id: p.id, status: p.status, rejectionReason: p.rejectionReason } : null;
    }
    const p = await manager.getRepository(ServiceProvider).findOne({ where: { id } });
    return p ? { id: p.id, status: p.status, rejectionReason: p.rejectionReason } : null;
  }

  private async verifyIdempotentApproval(manager: EntityManager, application: BusinessCapabilityApplication) {
    const roleType = ROLE_TYPE_BY_CAPABILITY[application.capabilityCode];
    const profileType = EXPECTED_PROFILE_TYPE_BY_CAPABILITY[application.capabilityCode];
    const profile = await this.loadProfileForIdempotencyCheck(manager, application);
    const role = roleType ? await manager.getRepository(AccountRole).findOne({
      where: { userId: application.requestedByUserId, roleType, workspaceAssignmentId: application.requestedByWorkspaceAssignmentId },
    }) : null;
    const capability = await manager.getRepository(BusinessCapability).findOne({
      where: { workspaceId: application.workspaceId, capabilityCode: application.capabilityCode },
    });

    const approvedStatus =
      application.capabilityCode === BusinessCapabilityCode.COMMERCE ? SellerStatus.APPROVED :
      application.capabilityCode === BusinessCapabilityCode.TRANSPORT ? ProviderStatus.VERIFIED :
      application.capabilityCode === BusinessCapabilityCode.SUPER_AGENT ? SuperAgentStatus.ACTIVE :
      ServiceProviderStatus.APPROVED;

    const consistent =
      !!profile && profile.status === approvedStatus &&
      !!role && role.status === AccountRoleStatus.ACTIVE && role.profileId === profile.id &&
      !!capability && capability.status === BusinessCapabilityStatus.ACTIVE;

    if (!consistent || !profileType) {
      throw new ConflictException({ code: 'CAPABILITY_APPROVAL_STATE_INCONSISTENT', message: 'CAPABILITY_APPROVAL_STATE_INCONSISTENT' });
    }
    return this.toApprovalResponse(application, profileType, profile!, role!, capability!);
  }

  private async verifyIdempotentRejection(manager: EntityManager, application: BusinessCapabilityApplication) {
    const roleType = ROLE_TYPE_BY_CAPABILITY[application.capabilityCode];
    const profileType = EXPECTED_PROFILE_TYPE_BY_CAPABILITY[application.capabilityCode];
    const profile = await this.loadProfileForIdempotencyCheck(manager, application);
    const role = roleType ? await manager.getRepository(AccountRole).findOne({
      where: { userId: application.requestedByUserId, roleType, workspaceAssignmentId: application.requestedByWorkspaceAssignmentId },
    }) : null;
    const capability = await manager.getRepository(BusinessCapability).findOne({
      where: { workspaceId: application.workspaceId, capabilityCode: application.capabilityCode },
    });

    // SUPER_AGENT has no REJECTED status value (see markProfileRejected's
    // own doc comment) -- a rejected SuperAgent stays PENDING with
    // rejectionReason recorded, so idempotency for it checks THAT instead
    // of a terminal status.
    const profileRejected = application.capabilityCode === BusinessCapabilityCode.COMMERCE
      ? profile?.status === SellerStatus.REJECTED
      : application.capabilityCode === BusinessCapabilityCode.TRANSPORT
        ? profile?.status === ProviderStatus.REJECTED
        : application.capabilityCode === BusinessCapabilityCode.SUPER_AGENT
          ? profile?.status === SuperAgentStatus.PENDING && !!profile?.rejectionReason
          : profile?.status === ServiceProviderStatus.REJECTED;

    const consistent =
      !!profile && profileRejected &&
      !!role && role.status === AccountRoleStatus.REJECTED &&
      (!capability || capability.status !== BusinessCapabilityStatus.ACTIVE);

    if (!consistent || !profileType) {
      throw new ConflictException({ code: 'CAPABILITY_REJECTION_STATE_INCONSISTENT', message: 'CAPABILITY_REJECTION_STATE_INCONSISTENT' });
    }
    return this.toRejectionResponse(application, profileType, profile!, role!);
  }

  private toApprovalResponse(
    application: BusinessCapabilityApplication,
    profileType: RoleProfileType,
    profile: { id: number; status: string },
    role: AccountRole,
    capability: BusinessCapability,
  ) {
    return {
      application: {
        id: application.id, capabilityCode: application.capabilityCode, status: application.status,
        submittedAt: application.submittedAt, reviewedAt: application.reviewedAt,
      },
      business: { id: application.businessId },
      workspace: { id: application.workspaceId },
      operationalProfile: { type: profileType, id: profile.id, status: profile.status },
      accountRole: { id: role.id, roleType: role.roleType, status: role.status, switchable: role.status === AccountRoleStatus.ACTIVE },
      capability: { code: capability.capabilityCode, status: capability.status },
    };
  }

  private toRejectionResponse(
    application: BusinessCapabilityApplication,
    profileType: RoleProfileType,
    profile: { id: number; status: string },
    role: AccountRole,
  ) {
    return {
      application: {
        id: application.id, capabilityCode: application.capabilityCode, status: application.status,
        submittedAt: application.submittedAt, reviewedAt: application.reviewedAt, rejectionReason: application.rejectionReason,
      },
      business: { id: application.businessId },
      workspace: { id: application.workspaceId },
      operationalProfile: { type: profileType, id: profile.id, status: profile.status },
      accountRole: { id: role.id, roleType: role.roleType, status: role.status, switchable: false },
      capability: null,
    };
  }

  /**
   * Business Capability Activation Stage B2. POST /business/:businessId/
   * capabilities/:code/apply's orchestration. See this file's own header
   * comment for the target end state. Never trusts businessId/workspaceId/
   * workspaceAssignmentId/accountRoleId/userId/profileId from the caller --
   * only `businessId` (route param, ownership re-derived server-side) and
   * the authenticated `user` are inputs; everything else is resolved fresh
   * from BusinessMembership/WorkspaceAssignment/SellerProfile/AccountRole.
   */
  /**
   * I2C. The Business a capability is activated for must be the exact
   * Business the caller is acting as. In a BUSINESS context the canonical
   * (server-resolved) businessId is authoritative: a route/body businessId
   * naming ANY other Business -- including another one the same account
   * owns -- is rejected explicitly, never silently retargeted. In a
   * PERSONAL/unbound context there is nothing to compare against; the
   * caller must have named an exact Business (route param), which the
   * existing ownership/workspace validation still verifies -- no first-
   * owned-Business or ownerId inference exists anywhere on this path. Every
   * other client-supplied identity hint (workspaceAssignmentId,
   * accountRoleId, profileId, commerceProfileId, ...) is non-authoritative
   * and ignored: those ids are only ever resolved server-side.
   */
  private assertActivationTargetMatchesContext(
    businessId: number,
    dto: ApplyCapabilityDto | undefined,
    roleContext?: RoleContext,
  ): void {
    assertBusinessWriteTarget(businessId, roleContext, {
      hintedBusinessId: dto?.businessId,
      codes: { identity: 'ACTIVATION_IDENTITY_MISMATCH', context: 'ACTIVATION_CONTEXT_MISMATCH' },
    });
  }

  /**
   * I2 legacy-Business transition. Owner-scoped, SERVER-derived read behind
   * "Connect your selling activity to a Business": which Businesses this
   * caller may start Selling for, and why not otherwise. Nothing here is
   * client-supplied identity -- the Business list is the caller's own owned
   * Businesses, the legacy Seller is the caller's own active unbound Seller
   * AccountRole (reported only so the UI can explain that it stays Personal;
   * it is NEVER bound, mutated or attached to any Business by this flow).
   */
  async getSellingConnectionOptions(user: User) {
    const legacySellers = await this.dataSource.getRepository(AccountRole).find({
      where: {
        userId: user.id,
        roleType: AccountRoleType.SELLER,
        status: AccountRoleStatus.ACTIVE,
        workspaceAssignmentId: IsNull(),
      },
      order: { id: 'ASC' },
    });
    const businesses = await this.dataSource.getRepository(Business).find({
      where: { user: { id: user.id } },
      order: { id: 'ASC' },
    });
    const options = await Promise.all(businesses.map((b) => this.describeSellingConnection(b, user.id)));
    return {
      legacySeller: legacySellers[0] ? { accountRoleId: legacySellers[0].id } : null,
      options,
    };
  }

  private async describeSellingConnection(business: Business, userId: number) {
    let blocker: string | null = null;
    let workspaceId: number | null = null;
    try {
      const context = await this.resolveOwnerWorkspaceContext(business.id, userId);
      workspaceId = context.workspaceId;
    } catch (e: any) {
      blocker = e?.response?.code ?? 'BUSINESS_WORKSPACE_UNRESOLVED';
    }

    // The one shared Selling-identity invariant (same function apply/approval use).
    if (!blocker) {
      const identity = await evaluateBusinessSellingIdentity(this.dataSource.manager, business.id);
      if (identity.ok === false) blocker = identity.code;
    }

    type SellingState = 'none' | 'pending' | 'active' | 'rejected' | 'suspended' | 'revoked';
    let sellingState = 'none' as SellingState;
    if (workspaceId != null) {
      const capability = await this.capabilityRepo.findOne({
        where: { workspaceId, capabilityCode: BusinessCapabilityCode.COMMERCE },
      });
      if (capability) {
        sellingState = capability.status as unknown as SellingState;
      } else {
        const latest = await this.applicationRepo.findOne({
          where: { workspaceId, capabilityCode: BusinessCapabilityCode.COMMERCE },
          order: { id: 'DESC' },
        });
        if (latest?.status === BusinessCapabilityApplicationStatus.PENDING) sellingState = 'pending';
        else if (latest?.status === BusinessCapabilityApplicationStatus.REJECTED) sellingState = 'rejected';
      }
    }

    if (!blocker) {
      if (sellingState === 'active') blocker = 'SELLING_ALREADY_ACTIVE';
      else if (sellingState === 'pending') blocker = 'SELLING_PENDING';
      else if (sellingState === 'suspended' || sellingState === 'revoked') blocker = 'SELLING_' + sellingState.toUpperCase();
    }

    return {
      businessId: business.id,
      businessName: business.tradingName || business.legalName,
      sellingState,
      eligible: blocker === null,
      blocker,
    };
  }

  /**
   * I2 legacy-Business transition. The explicit, owner-initiated "start
   * Selling for THIS Business" write. Validates -- server-side, from the
   * caller's own authority, never from the request -- everything the mission
   * requires BEFORE delegating to the canonical I2C apply: canonical acting
   * Business match (route/body/context), owner + active membership, exact
   * default workspace + valid assignment, exactly one canonical Business
   * CommerceProfile, and no active/pending/suspended Selling already. It then
   * creates a NEW Business-bound Seller AccountRole through the canonical
   * mechanism. The caller's legacy unbound Seller role and SellerProfile are
   * never read as authority and never modified: binding them in place would
   * re-home their products, orders, conversations and the Personal profile
   * linked to that SellerProfile onto a Business.
   */
  async connectSelling(businessId: number, user: User, dto: ApplyCapabilityDto, roleContext?: RoleContext) {
    assertBusinessWriteTarget(businessId, roleContext, {
      hintedBusinessId: dto?.businessId,
      codes: { identity: 'ACTIVATION_IDENTITY_MISMATCH', context: 'ACTIVATION_CONTEXT_MISMATCH' },
    });
    // Ownership first: a non-owner must see BUSINESS_OWNER_REQUIRED, never Business facts.
    await this.resolveOwnerWorkspaceContext(businessId, user.id);
    const business = await this.dataSource.getRepository(Business).findOne({ where: { id: businessId } });
    if (!business) throw new NotFoundException({ code: 'BUSINESS_NOT_FOUND', message: 'BUSINESS_NOT_FOUND' });
    const option = await this.describeSellingConnection(business, user.id);
    if (option.blocker) {
      throw new ConflictException({ code: option.blocker, message: option.blocker });
    }
    return this.applyForCapability(businessId, 'commerce', user, { applicationData: dto?.applicationData }, roleContext);
  }

  async applyForCapability(
    businessId: number,
    codeParam: string,
    user: User,
    dto: ApplyCapabilityDto,
    roleContext?: RoleContext,
  ) {
    this.assertActivationTargetMatchesContext(businessId, dto, roleContext);
    const code = this.parseCapabilityCode(codeParam);
    if (!APPLICABLE_CAPABILITY_CODES.has(code)) {
      // CARGO (or any future code with no AccountRoleType/profile mapping)
      // -- never silently treated as an applicable acting persona.
      throw new ConflictException({ code: 'CAPABILITY_NOT_SUPPORTED', message: 'CAPABILITY_NOT_SUPPORTED' });
    }

    // Stage B7C: identity verification, checked before anything else --
    // same ordering legacy Seller/Transport/SuperAgent apply endpoints
    // already use (gate first, create nothing if ineligible).
    const requiredFeature = VERIFICATION_FEATURE_BY_CAPABILITY[code];
    if (requiredFeature) {
      await this.verification.requireFeature(user.id, requiredFeature);
    }

    const workspaceSpecific = WORKSPACE_SPECIFIC_CAPABILITY_CODES.has(code);
    if (workspaceSpecific && dto?.workspaceId == null) {
      throw new BadRequestException({ code: 'WORKSPACE_ID_REQUIRED', message: 'WORKSPACE_ID_REQUIRED' });
    }
    const explicitWorkspaceId = workspaceSpecific ? Number(dto.workspaceId) : undefined;

    // Fast-fail pre-checks before opening a transaction -- friendly errors
    // for the common case. Re-run, authoritatively, inside the transaction
    // below (Stage B2 mission §10 step 1-3) since these can race with a
    // concurrent request between here and the transaction's own reads.
    await this.resolveOwnerWorkspaceContext(businessId, user.id, undefined, explicitWorkspaceId);
    if (code === BusinessCapabilityCode.COMMERCE) await assertBusinessSellingIdentity(this.dataSource.manager, businessId);
    await this.checkCapabilityNotGranted(businessId, code);
    // (workspaceId isn't known yet at this outer layer without a second
    // resolve call; validateNoPending's own re-check happens inside the
    // transaction using the freshly re-resolved workspaceId instead.)

    try {
      return await this.dataSource.transaction(async (manager) => {
        const context = await this.resolveOwnerWorkspaceContext(businessId, user.id, manager, explicitWorkspaceId);
        if (code === BusinessCapabilityCode.COMMERCE) await assertBusinessSellingIdentity(manager, businessId, context.workspaceId);
        await this.checkCapabilityNotGranted(businessId, code, manager, context.workspaceId);

        const applicationRepo = manager.getRepository(BusinessCapabilityApplication);
        const pending = await applicationRepo.findOne({
          where: { workspaceId: context.workspaceId, capabilityCode: code, status: BusinessCapabilityApplicationStatus.PENDING },
        });
        if (pending) {
          throw new ConflictException({ code: 'CAPABILITY_APPLICATION_ALREADY_PENDING', message: 'CAPABILITY_APPLICATION_ALREADY_PENDING' });
        }

        const businessRepo = manager.getRepository(Business);
        const business = await businessRepo.findOne({ where: { id: businessId } });
        if (!business) throw new NotFoundException({ code: 'BUSINESS_NOT_FOUND', message: 'BUSINESS_NOT_FOUND' });

        // Stage B5B: dispatch to the capability-specific profile/role
        // resolver. Each returns the same {id, status}-shaped profile and
        // a real AccountRole, exactly like resolveSellerProfile/
        // resolveSellerAccountRole always have -- COMMERCE's own branch is
        // untouched, byte-for-byte, from Stage B2.
        let profileType: RoleProfileType;
        let profile: { id: number; status: string };
        let role: AccountRole;
        if (code === BusinessCapabilityCode.COMMERCE) {
          profileType = RoleProfileType.SELLER_PROFILE;
          const sellerProfile = await this.resolveSellerProfile(manager, business, user);
          profile = { id: sellerProfile.id, status: sellerProfile.status };
          role = await this.resolveSellerAccountRole(manager, user, sellerProfile, context.workspaceAssignmentId);
        } else if (code === BusinessCapabilityCode.TRANSPORT) {
          profileType = RoleProfileType.TRANSPORT_PROVIDER;
          const transportProvider = await this.resolveTransportProviderProfile(manager, business, dto?.applicationData);
          profile = { id: transportProvider.id, status: transportProvider.status };
          role = await this.resolveOperationalAccountRole(
            manager, user, AccountRoleType.TRANSPORT_PROVIDER, RoleProfileType.TRANSPORT_PROVIDER,
            transportProvider.id, context.workspaceAssignmentId,
          );
        } else if (code === BusinessCapabilityCode.SUPER_AGENT) {
          profileType = RoleProfileType.SUPER_AGENT;
          const workspace = await manager.getRepository(OperationalWorkspace).findOne({ where: { id: context.workspaceId } });
          const superAgent = await this.resolveSuperAgentProfile(manager, workspace!, user, dto?.applicationData);
          profile = { id: superAgent.id, status: superAgent.status };
          role = await this.resolveOperationalAccountRole(
            manager, user, AccountRoleType.SUPER_AGENT, RoleProfileType.SUPER_AGENT,
            superAgent.id, context.workspaceAssignmentId,
          );
        } else {
          // SERVICE (Stage B6B) -- Business-level cardinality like
          // TRANSPORT, so it stays on the Business's default workspace
          // resolved by resolveOwnerWorkspaceContext above.
          profileType = RoleProfileType.SERVICE_PROVIDER;
          const serviceProvider = await this.resolveServiceProviderProfile(manager, business, user);
          profile = { id: serviceProvider.id, status: serviceProvider.status };
          role = await this.resolveOperationalAccountRole(
            manager, user, AccountRoleType.SERVICE_PROVIDER, RoleProfileType.SERVICE_PROVIDER,
            serviceProvider.id, context.workspaceAssignmentId,
          );
        }

        const applicationRepo2 = manager.getRepository(BusinessCapabilityApplication);
        const application = await applicationRepo2.save(applicationRepo2.create({
          businessId: context.businessId,
          workspaceId: context.workspaceId,
          capabilityCode: code,
          status: BusinessCapabilityApplicationStatus.PENDING,
          requestedByUserId: user.id,
          requestedByWorkspaceAssignmentId: context.workspaceAssignmentId,
          operationalProfileType: profileType,
          operationalProfileId: profile.id,
          applicationData: this.sanitizeApplicationData(dto?.applicationData),
          submittedAt: new Date(),
        }));

        return this.toResponse(application, profileType, profile, role, context.businessId, context.workspaceId);
      });
    } catch (e: any) {
      if (this.isUniqueViolation(e, 'UQ_bca_workspace_code_pending')) {
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_ALREADY_PENDING', message: 'CAPABILITY_APPLICATION_ALREADY_PENDING' });
      }
      if (this.isUniqueViolation(e)) {
        // Any other constraint race (UQ_seller_profile_business, Migration 8's
        // AccountRole uniqueness) -- never leak raw SQL/constraint text to
        // API consumers (Stage B2 mission §11/§30); a concurrent submission
        // colliding on organizational identity is the same class of conflict.
        throw new ConflictException({ code: 'CAPABILITY_APPLICATION_ALREADY_PENDING', message: 'CAPABILITY_APPLICATION_ALREADY_PENDING' });
      }
      throw e;
    }
  }

  // ── SellerProfile resolution/reuse (Stage B2 mission §8) ────────────────
  private async resolveSellerProfile(manager: EntityManager, business: Business, user: User): Promise<SellerProfile> {
    const sellerProfileRepo = manager.getRepository(SellerProfile);
    const existing = await sellerProfileRepo.findOne({ where: { businessId: business.id } });

    if (!existing) {
      // Case A: no SellerProfile for this Business -- create it, deriving
      // every field from the Business record itself (same pattern
      // BusinessService.activateSeller() already established), never from
      // client-supplied identity fields.
      return sellerProfileRepo.save(sellerProfileRepo.create({
        user,
        businessId: business.id,
        businessName: business.tradingName || business.legalName,
        businessDescription: business.description,
        businessCategory: business.category,
        address: business.address,
        phone: business.phone,
        regionId: business.regionId,
        businessRegion: business.region,
        districtId: business.districtId,
        businessDistrict: business.district,
        wardId: business.wardId,
        businessCity: business.ward,
        registrationNumber: business.registrationNumber,
        tinNumber: business.tinNumber,
        businessLicenseNumber: business.businessLicenseNumber,
        sellerType: 'business',
        status: SellerStatus.PENDING,
      }));
    }

    if (existing.status === SellerStatus.REJECTED) {
      // Case B: reapplication after an earlier rejection -- reuse the same
      // operational identity, never fabricate a second one for this Business
      // (UQ_seller_profile_business would reject a second row anyway).
      existing.status = SellerStatus.PENDING;
      existing.rejectionReason = null;
      return sellerProfileRepo.save(existing);
    }

    if (existing.status === SellerStatus.PENDING) {
      // Case C's "orphaned" half: we already confirmed (above, before this
      // method runs) that no LIVE PENDING application exists for this
      // workspace+COMMERCE. A PENDING SellerProfile with no matching
      // application is therefore a historical, pre-Stage-B state (AR37's
      // exact shape: SellerProfile 5 / AccountRole 37, Business "AI Verify
      // Test") -- never silently adopted into the new lifecycle.
      throw new ConflictException({
        code: 'LEGACY_PENDING_COMMERCE_REQUIRES_RECONCILIATION',
        message: 'LEGACY_PENDING_COMMERCE_REQUIRES_RECONCILIATION',
      });
    }

    if (existing.status === SellerStatus.APPROVED) {
      // Case D: an APPROVED profile reaching this point means the earlier
      // checkCapabilityNotGranted() call found NO ACTIVE/SUSPENDED/REVOKED
      // BusinessCapability at all for this workspace+COMMERCE (those are
      // already blocked upstream) -- i.e. an approved operational identity
      // with no corresponding entitlement. A genuine inconsistency; never
      // inferred/repaired here.
      throw new ConflictException({
        code: 'SELLER_APPLICATION_STATE_INCONSISTENT',
        message: 'SELLER_APPLICATION_STATE_INCONSISTENT',
      });
    }

    // Case E (SUSPENDED) and any other status: individual Seller suspension
    // is a completely different lifecycle axis (Stage A2) -- never treated
    // as "eligible to reapply."
    throw new ConflictException({
      code: 'SELLER_APPLICATION_STATE_INCONSISTENT',
      message: 'SELLER_APPLICATION_STATE_INCONSISTENT',
    });
  }

  // ── Seller AccountRole resolution/reuse (Stage B2 mission §9) ───────────
  private async resolveSellerAccountRole(
    manager: EntityManager,
    user: User,
    profile: SellerProfile,
    workspaceAssignmentId: number,
  ): Promise<AccountRole> {
    const accountRoleRepo = manager.getRepository(AccountRole);
    // Exact key per Migration 8's own uniqueness contract -- never a bare
    // (userId, roleType) lookup, which could find a DIFFERENT Business's
    // bound role for the same human.
    const existing = await accountRoleRepo.findOne({
      where: { userId: user.id, roleType: AccountRoleType.SELLER, workspaceAssignmentId },
    });

    if (!existing) {
      return accountRoleRepo.save(accountRoleRepo.create({
        userId: user.id,
        roleType: AccountRoleType.SELLER,
        status: AccountRoleStatus.PENDING,
        profileType: RoleProfileType.SELLER_PROFILE,
        profileId: profile.id,
        capabilities: {},
        contextVersion: 1,
        workspaceAssignmentId,
      }));
    }

    if (existing.status === AccountRoleStatus.REJECTED) {
      existing.status = AccountRoleStatus.PENDING;
      existing.profileId = profile.id;
      existing.statusReason = null;
      existing.contextVersion = existing.contextVersion + 1;
      return accountRoleRepo.save(existing);
    }

    // ACTIVE/PENDING/SUSPENDED reaching here has no consistent explanation
    // given the SellerProfile-side checks above already ran first (a
    // PENDING/ACTIVE/SUSPENDED profile would already have thrown) -- never
    // silently reuse or reactivate a role application submission didn't
    // itself create.
    throw new ConflictException({
      code: 'SELLER_APPLICATION_STATE_INCONSISTENT',
      message: 'SELLER_APPLICATION_STATE_INCONSISTENT',
    });
  }

  // ══════════════════════════════════════════════════════════════════════
  // Business Capability Activation Stage B5B -- TRANSPORT/SUPER_AGENT
  // profile resolution. Same reuse-or-create discipline as
  // resolveSellerProfile/resolveSellerAccountRole above (which stay
  // completely untouched); the two new verticals differ from Seller and
  // from EACH OTHER only in cardinality, exactly per the B5.0 contract:
  // TransportProvider is one profile per BUSINESS (server derives it from
  // `business`, mirroring resolveSellerProfile's own per-Business
  // reuse-or-create); SuperAgent is one profile per WORKSPACE (server
  // derives it from the already-resolved `workspace`, never from
  // businessId directly -- SuperAgent carries no businessId column at
  // all, by design).
  // ══════════════════════════════════════════════════════════════════════

  /** TransportProvider resolution (Stage B5B) -- one canonical company/fleet profile per Business, mirroring resolveSellerProfile's per-Business reuse-or-create exactly. */
  private async resolveTransportProviderProfile(
    manager: EntityManager,
    business: Business,
    applicationData: Record<string, unknown> | undefined,
  ): Promise<TransportProvider> {
    const providerRepo = manager.getRepository(TransportProvider);
    const existing = await providerRepo.findOne({ where: { businessId: business.id } });

    if (!existing) {
      // TransportProvider.type has no Business-level equivalent field to
      // derive it from (unlike name/contact/registration, which all come
      // straight off the Business row) -- the ONLY capability-specific
      // client input this application accepts, read from the opaque
      // applicationData blob and validated against the real enum.
      const rawType = (applicationData as any)?.type;
      const type = (Object.values(ProviderType) as string[]).includes(rawType) ? (rawType as ProviderType) : null;
      if (!type) {
        throw new BadRequestException({ code: 'TRANSPORT_PROVIDER_TYPE_REQUIRED', message: 'TRANSPORT_PROVIDER_TYPE_REQUIRED' });
      }
      return providerRepo.save(providerRepo.create({
        businessId: business.id,
        name: business.tradingName || business.legalName,
        type,
        contactPhone: business.phone,
        contactEmail: business.email,
        registrationNumber: business.registrationNumber,
        description: business.description,
        status: ProviderStatus.PENDING,
      }));
    }

    if (existing.status === ProviderStatus.REJECTED) {
      // Reapplication after an earlier rejection -- reuse the same
      // organizational identity, never fabricate a second one for this
      // Business (UQ_transport_provider_business would reject a second
      // row anyway).
      existing.status = ProviderStatus.PENDING;
      existing.rejectionReason = null;
      return providerRepo.save(existing);
    }

    if (existing.status === ProviderStatus.PENDING) {
      // Already confirmed (checkCapabilityNotGranted) that no live
      // TRANSPORT capability exists for this workspace, and the caller
      // already confirmed no live PENDING application exists either -- a
      // PENDING TransportProvider with neither is an inconsistency, never
      // silently reused.
      throw new ConflictException({
        code: 'TRANSPORT_APPLICATION_STATE_INCONSISTENT',
        message: 'TRANSPORT_APPLICATION_STATE_INCONSISTENT',
      });
    }

    // VERIFIED/ACTIVE/SUSPENDED/INACTIVE/TESTING reaching here means an
    // operational identity already exists with no corresponding live
    // capability -- a genuine inconsistency; never inferred/repaired here.
    throw new ConflictException({
      code: 'TRANSPORT_APPLICATION_STATE_INCONSISTENT',
      message: 'TRANSPORT_APPLICATION_STATE_INCONSISTENT',
    });
  }

  /**
   * SuperAgent resolution (Stage B5B, city+reapply fixed in B7C) -- one hub
   * profile per OperationalWorkspace, never per Business (see
   * super-agent.entity.ts's own doc comment: Parcel.superAgent/
   * destinationSuperAgent already treat SuperAgent.id as the hub itself).
   *
   * B7C: `city` MUST be a genuine operating location, never
   * `workspace.name` (an arbitrary Business/workspace display string) --
   * every hub-operations feature (rate lookups, nearby-agent discovery,
   * route pricing, parcel origin tagging) keys off this field expecting a
   * real Tanzania location. Resolved via the existing TzLocationService
   * (the same ward/district/region dataset the rest of Kentexa already
   * uses), never a second city taxonomy. Fails closed if no match.
   */
  private async resolveSuperAgentProfile(
    manager: EntityManager,
    workspace: OperationalWorkspace,
    user: User,
    applicationData: Record<string, unknown> | undefined,
  ): Promise<SuperAgent> {
    const rawCity = typeof (applicationData as any)?.city === 'string' ? (applicationData as any).city.trim() : '';
    if (!rawCity) {
      throw new BadRequestException({ code: 'SUPER_AGENT_CITY_REQUIRED', message: 'SUPER_AGENT_CITY_REQUIRED' });
    }
    const resolvedLocation = await this.tzLocation.resolveAgentLocation(rawCity);
    if (!resolvedLocation) {
      throw new BadRequestException({ code: 'SUPER_AGENT_CITY_INVALID', message: 'SUPER_AGENT_CITY_INVALID' });
    }
    // District is the canonical operating-city granularity the rest of the
    // hub-operations code (rate cards, nearby-agent search, route pricing)
    // actually keys off -- resolveAgentLocation() falls back to the ward's
    // own district when a ward matched, so this is always populated
    // whenever resolvedLocation is non-null.
    const city = resolvedLocation.district as string;

    const superAgentRepo = manager.getRepository(SuperAgent);
    const existing = await superAgentRepo.findOne({ where: { workspaceId: workspace.id } });

    if (!existing) {
      return superAgentRepo.save(superAgentRepo.create({
        user,
        workspaceId: workspace.id,
        businessName: workspace.name,
        city,
        status: SuperAgentStatus.PENDING,
      }));
    }

    // B7C: reapply after rejection. SuperAgentStatus has no REJECTED value
    // (see that entity's own enum) -- markProfileRejected()'s SUPER_AGENT
    // branch instead leaves status PENDING and records rejectionReason.
    // That exact combination (status PENDING AND rejectionReason present)
    // is therefore the deterministic, schema-free signal that this specific
    // row was rejected and may be reapplied for -- never a schema change,
    // never a guess. A genuinely still-under-review PENDING row (never
    // rejected, rejectionReason null) cannot reach this method at all in
    // that state, since applyForCapability()'s own validateNoPending()
    // check on the BusinessCapabilityApplication row already blocks a
    // second submission while one is live.
    if (existing.status === SuperAgentStatus.PENDING && existing.rejectionReason) {
      existing.city = city;
      existing.businessName = workspace.name;
      existing.rejectionReason = null;
      return superAgentRepo.save(existing);
    }

    // Any other existing row (ACTIVE, SUSPENDED, or a PENDING row with no
    // recorded rejection -- a genuine inconsistency) -- fail closed rather
    // than silently reuse or guess.
    throw new ConflictException({
      code: 'SUPER_AGENT_APPLICATION_STATE_INCONSISTENT',
      message: 'SUPER_AGENT_APPLICATION_STATE_INCONSISTENT',
    });
  }

  /**
   * ServiceProvider resolution (Stage B6B) -- one canonical company-wide
   * profile per Business, mirroring resolveTransportProviderProfile's
   * per-Business reuse-or-create exactly (same cardinality: TRANSPORT and
   * SERVICE are both Business-level, unlike SUPER_AGENT's per-workspace
   * one). Unlike resolveTransportProviderProfile, ServiceProvider.user/
   * userId is a REQUIRED field on the entity (never nullable), so this
   * always sets `user` -- there is no "userId:null Business-bound
   * exception" to mirror here; isProfileValid's ordinary same-user check
   * already covers ServiceProvider correctly, exactly like SellerProfile.
   * No capability-specific client input is needed (unlike TransportProvider.type):
   * every field is derived from the Business record itself, and
   * `primaryCategory` stays null -- each ServiceAd keeps its own category
   * (see service-provider.entity.ts's own doc comment).
   */
  private async resolveServiceProviderProfile(manager: EntityManager, business: Business, user: User): Promise<ServiceProvider> {
    const providerRepo = manager.getRepository(ServiceProvider);
    const existing = await providerRepo.findOne({ where: { businessId: business.id } });

    if (!existing) {
      return providerRepo.save(providerRepo.create({
        user,
        businessId: business.id,
        businessName: business.tradingName || business.legalName,
        businessDescription: business.description,
        city: business.ward,
        address: business.address,
        contactPhone: business.phone,
        registrationNumber: business.registrationNumber,
        status: ServiceProviderStatus.PENDING,
      }));
    }

    if (existing.status === ServiceProviderStatus.REJECTED) {
      // Reapplication after an earlier rejection -- reuse the same
      // organizational identity, never fabricate a second one for this
      // Business (UQ_service_provider_business would reject a second row
      // anyway).
      existing.status = ServiceProviderStatus.PENDING;
      existing.rejectionReason = null;
      return providerRepo.save(existing);
    }

    if (existing.status === ServiceProviderStatus.PENDING) {
      // Already confirmed (checkCapabilityNotGranted) that no live SERVICE
      // capability exists for this workspace, and the caller already
      // confirmed no live PENDING application exists either -- a PENDING
      // ServiceProvider with neither is an inconsistency, never silently
      // reused.
      throw new ConflictException({
        code: 'SERVICE_APPLICATION_STATE_INCONSISTENT',
        message: 'SERVICE_APPLICATION_STATE_INCONSISTENT',
      });
    }

    // APPROVED reaching here means an operational identity already exists
    // with no corresponding live capability -- a genuine inconsistency;
    // never inferred/repaired here.
    throw new ConflictException({
      code: 'SERVICE_APPLICATION_STATE_INCONSISTENT',
      message: 'SERVICE_APPLICATION_STATE_INCONSISTENT',
    });
  }

  /**
   * Generic operational AccountRole resolution (Stage B5B), parameterized
   * over roleType/profileType -- reused by both TRANSPORT_PROVIDER and
   * SUPER_AGENT, same exact-key lookup and REJECTED-reapplication
   * discipline as resolveSellerAccountRole (kept as its own untouched
   * method above rather than folded into this one, so Stage B2/B3's own
   * proven Commerce path never depends on a shared generalization).
   */
  private async resolveOperationalAccountRole(
    manager: EntityManager,
    user: User,
    roleType: AccountRoleType,
    profileType: RoleProfileType,
    profileId: number,
    workspaceAssignmentId: number,
  ): Promise<AccountRole> {
    const accountRoleRepo = manager.getRepository(AccountRole);
    const existing = await accountRoleRepo.findOne({
      where: { userId: user.id, roleType, workspaceAssignmentId },
    });

    if (!existing) {
      return accountRoleRepo.save(accountRoleRepo.create({
        userId: user.id,
        roleType,
        status: AccountRoleStatus.PENDING,
        profileType,
        profileId,
        capabilities: {},
        contextVersion: 1,
        workspaceAssignmentId,
      }));
    }

    if (existing.status === AccountRoleStatus.REJECTED) {
      existing.status = AccountRoleStatus.PENDING;
      existing.profileId = profileId;
      existing.statusReason = null;
      existing.contextVersion = existing.contextVersion + 1;
      return accountRoleRepo.save(existing);
    }

    throw new ConflictException({
      code: 'OPERATIONAL_APPLICATION_STATE_INCONSISTENT',
      message: 'OPERATIONAL_APPLICATION_STATE_INCONSISTENT',
    });
  }

  /**
   * Business Capability Activation Stage B2 mission §2/§3. Server-derives
   * the ONLY workspace binding this endpoint will ever use, from the
   * authenticated user's own BusinessMembership/WorkspaceAssignment chain
   * -- never from a client-supplied id, UNLESS `explicitWorkspaceId` is
   * passed (Stage B5B): SUPER_AGENT is workspace-specific by cardinality
   * (one hub = one workspace = one SuperAgent profile, per the B5.0
   * contract), so its application must target a real, already-existing,
   * non-default workspace the owner names -- COMMERCE/TRANSPORT continue
   * to resolve the Business's default workspace exactly as before,
   * passing no explicitWorkspaceId. Either way the returned workspaceId
   * is only ever one this exact user has an ACTIVE WorkspaceAssignment
   * for on this exact Business -- never a client-asserted business/
   * workspace pairing taken on faith. Fails closed with a distinct,
   * stable code for each broken link in the chain.
   */
  private async resolveOwnerWorkspaceContext(
    businessId: number,
    userId: number,
    manager?: EntityManager,
    explicitWorkspaceId?: number,
  ): Promise<OwnerWorkspaceContext> {
    const runner = manager ?? this.dataSource.manager;
    const rows: Array<{
      businessId: number; businessStatus: string;
      workspaceId: number | null; workspaceStatus: string | null;
      membershipId: number | null; membershipStatus: string | null; roleTemplate: string | null;
      workspaceAssignmentId: number | null; assignmentStatus: string | null;
    }> = explicitWorkspaceId != null
      ? await runner.query(
        `
        SELECT b.id AS "businessId", b.status AS "businessStatus",
               w.id AS "workspaceId", w.status AS "workspaceStatus",
               bm.id AS "membershipId", bm.status AS "membershipStatus", bm."roleTemplate",
               wa.id AS "workspaceAssignmentId", wa.status AS "assignmentStatus"
        FROM business b
        LEFT JOIN operational_workspace w ON w."businessId" = b.id AND w.id = $3
        LEFT JOIN business_membership bm ON bm."businessId" = b.id AND bm."userId" = $2
        LEFT JOIN workspace_assignment wa ON wa."businessMembershipId" = bm.id AND wa."workspaceId" = w.id
        WHERE b.id = $1
        `,
        [businessId, userId, explicitWorkspaceId],
      )
      : await runner.query(
        `
        SELECT b.id AS "businessId", b.status AS "businessStatus",
               w.id AS "workspaceId", w.status AS "workspaceStatus",
               bm.id AS "membershipId", bm.status AS "membershipStatus", bm."roleTemplate",
               wa.id AS "workspaceAssignmentId", wa.status AS "assignmentStatus"
        FROM business b
        LEFT JOIN operational_workspace w ON w."businessId" = b.id AND w."isDefault" = true
        LEFT JOIN business_membership bm ON bm."businessId" = b.id AND bm."userId" = $2
        LEFT JOIN workspace_assignment wa ON wa."businessMembershipId" = bm.id AND wa."workspaceId" = w.id
        WHERE b.id = $1
        `,
        [businessId, userId],
      );

    if (!rows.length) throw new NotFoundException({ code: 'BUSINESS_NOT_FOUND', message: 'BUSINESS_NOT_FOUND' });
    const row = rows[0];

    if (row.businessStatus !== 'active') {
      throw new ConflictException({ code: 'BUSINESS_NOT_ACTIVE', message: 'BUSINESS_NOT_ACTIVE' });
    }
    if (!row.membershipId || row.membershipStatus !== 'active' || row.roleTemplate !== 'owner') {
      throw new ForbiddenException({ code: 'BUSINESS_OWNER_REQUIRED', message: 'BUSINESS_OWNER_REQUIRED' });
    }
    if (!row.workspaceId || row.workspaceStatus !== 'active') {
      throw new ConflictException({ code: 'WORKSPACE_NOT_ACTIVE', message: 'WORKSPACE_NOT_ACTIVE' });
    }
    if (!row.workspaceAssignmentId || row.assignmentStatus !== 'active') {
      throw new ConflictException({ code: 'BUSINESS_WORKSPACE_UNRESOLVED', message: 'BUSINESS_WORKSPACE_UNRESOLVED' });
    }

    return { businessId: row.businessId, workspaceId: row.workspaceId, workspaceAssignmentId: row.workspaceAssignmentId };
  }

  private async checkCapabilityNotGranted(
    businessId: number,
    code: BusinessCapabilityCode,
    manager?: EntityManager,
    knownWorkspaceId?: number,
  ): Promise<void> {
    const workspaceId = knownWorkspaceId ?? (await this.resolveOwnerWorkspaceContextWorkspaceIdOnly(businessId, manager));
    const repo = manager ? manager.getRepository(BusinessCapability) : this.capabilityRepo;
    const capability = await repo.findOne({ where: { workspaceId, capabilityCode: code } });
    if (!capability) return;
    if (capability.status === BusinessCapabilityStatus.ACTIVE) {
      throw new ConflictException({ code: 'CAPABILITY_ALREADY_ACTIVE', message: 'CAPABILITY_ALREADY_ACTIVE' });
    }
    if (capability.status === BusinessCapabilityStatus.SUSPENDED) {
      throw new ConflictException({ code: 'CAPABILITY_SUSPENDED', message: 'CAPABILITY_SUSPENDED' });
    }
    // REVOKED (Stage B2 mission §6): existing BusinessCapability semantics
    // don't establish whether a fresh application should be allowed after
    // revocation -- fail closed rather than guessing or changing capability
    // lifecycle semantics inside this stage.
    throw new ConflictException({
      code: 'CAPABILITY_REVOKED_REQUIRES_RECONCILIATION',
      message: 'CAPABILITY_REVOKED_REQUIRES_RECONCILIATION',
    });
  }

  private async resolveOwnerWorkspaceContextWorkspaceIdOnly(businessId: number, manager?: EntityManager): Promise<number> {
    // Only reached from the OUTER (pre-transaction) pre-check, where the
    // caller hasn't resolved a workspaceId yet -- a lightweight read of the
    // Business's own default workspace, independent of ownership (the
    // outer resolveOwnerWorkspaceContext call already validated ownership
    // moments earlier in applyForCapability()).
    const runner = manager ?? this.dataSource.manager;
    const rows = await runner.query(
      `SELECT id FROM operational_workspace WHERE "businessId" = $1 AND "isDefault" = true`,
      [businessId],
    );
    if (!rows.length) throw new ConflictException({ code: 'BUSINESS_WORKSPACE_UNRESOLVED', message: 'BUSINESS_WORKSPACE_UNRESOLVED' });
    return rows[0].id;
  }

  private parseCapabilityCode(code: string): BusinessCapabilityCode {
    const normalized = (code || '').toLowerCase();
    const valid = (Object.values(BusinessCapabilityCode) as string[]).includes(normalized);
    if (!valid) {
      throw new BadRequestException({ code: 'CAPABILITY_NOT_SUPPORTED', message: 'CAPABILITY_NOT_SUPPORTED' });
    }
    return normalized as BusinessCapabilityCode;
  }

  private sanitizeApplicationData(data: unknown): Record<string, unknown> | null {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (AUTHORITY_LIKE_KEYS.has(key)) continue;
      clean[key] = value;
    }
    return Object.keys(clean).length ? clean : null;
  }

  private isUniqueViolation(e: any, constraintName?: string): boolean {
    const pgCode = e?.code || e?.driverError?.code;
    if (pgCode !== '23505') return false;
    if (!constraintName) return true;
    const text = String(e?.detail || e?.driverError?.detail || e?.message || '');
    return text.includes(constraintName);
  }

  private toResponse(
    application: BusinessCapabilityApplication,
    profileType: RoleProfileType,
    profile: { id: number; status: string },
    role: AccountRole,
    businessId: number,
    workspaceId: number,
  ) {
    return {
      application: {
        id: application.id,
        capabilityCode: application.capabilityCode,
        status: application.status,
        submittedAt: application.submittedAt,
      },
      business: { id: businessId },
      workspace: { id: workspaceId },
      operationalProfile: {
        type: profileType,
        id: profile.id,
        status: profile.status,
      },
      accountRole: {
        id: role.id,
        roleType: role.roleType,
        // Always false here by construction -- role.status is always
        // AccountRoleStatus.PENDING at this point, and
        // RoleContextService.isSwitchable() requires ACTIVE. See the
        // dedicated regression test asserting this against the real
        // isSwitchable() implementation (Stage B2 mission §15).
        status: role.status,
        switchable: false,
      },
    };
  }
}
