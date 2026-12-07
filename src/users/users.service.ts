import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { CommerceProfilesService } from '../commerce-profiles/commerce-profiles.service';
import { CommerceProfileType } from '../commerce-profiles/entities/commerce-profile.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private userRepo: Repository<User>,
    private commerceProfiles: CommerceProfilesService,
  ) {}

  /** Recommendations: the person's own choice to use their recent views for suggestions. */
  async setPersonalSuggestions(userId: number, enabled: boolean): Promise<{ personalSuggestions: boolean }> {
    await this.userRepo.update(userId, { personalSuggestions: enabled } as any);
    return { personalSuggestions: enabled };
  }

  /** Privacy (issue #365): the person's own yes or no to KenteXa's news and offers. */
  async setMarketingOptOut(userId: number, optOut: boolean): Promise<{ marketingOptOut: boolean; marketingOptOutAt: Date | null }> {
    const at = optOut ? new Date() : null;
    await this.userRepo.update(userId, { marketingOptOut: optOut, marketingOptOutAt: at } as any);
    return { marketingOptOut: optOut, marketingOptOutAt: at };
  }

  // Destructuring off a User instance produces a plain object, which drops
  // the entity's prototype — the @Exclude() decorators on otp/otpExpiry/
  // otpAttempts never fire because ClassSerializerInterceptor only acts on
  // real class instances. Every field that must never leave this service
  // has to be stripped explicitly here, not left to the decorator.
  //
  // Same prototype-loss problem hits the other direction too: kentexaId is
  // a getter (not an own property), so it's silently dropped by the same
  // destructure unless re-added explicitly here.
  private exclude(
    user: User,
  ): Omit<User, 'password' | 'otp' | 'otpExpiry' | 'otpAttempts'> {
    const { password, otp, otpExpiry, otpAttempts, ...result } = user;
    return { ...result, kentexaId: user.kentexaId };
  }

  async create(dto: CreateUserDto) {
    const existing = await this.userRepo.findOne({
      where: { email: dto.email },
    });
    if (existing) throw new ConflictException('Email already in use');
    const hashed = await bcrypt.hash(dto.password, 10);
    const user = this.userRepo.create({ ...dto, password: hashed });
    const saved = await this.userRepo.save(user);
    return this.exclude(saved);
  }

  async adminLookup(query?: string) {
    const q = String(query || '').trim();
    if (q.length < 2) return [];
    const users = await this.userRepo
      .createQueryBuilder('user')
      .where('LOWER(user.name) LIKE LOWER(:q)', { q: `%${q}%` })
      .orWhere('user.phone LIKE :phone', { phone: `%${q}%` })
      .orWhere('LOWER(user.email) LIKE LOWER(:email)', { email: `%${q}%` })
      .orderBy('user.name', 'ASC')
      .take(20)
      .getMany();
    return users.map((user) => ({
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      isVerified: user.isVerified,
      role: user.role,
    }));
  }

  async findAll() {
    const users = await this.userRepo.find();
    return users.map((u) => this.exclude(u));
  }

  async findOne(id: number) {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user) throw new NotFoundException(`User #${id} not found`);
    return this.exclude(user);
  }

  async findByEmail(email: string): Promise<User> {
    const user = await this.userRepo.findOne({ where: { email } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async update(id: number, dto: UpdateUserDto) {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user) throw new NotFoundException(`User #${id} not found`);

    // ✅ Check phone uniqueness before saving
    if (dto.phone && dto.phone !== user.phone) {
      const existingPhone = await this.userRepo.findOne({
        where: { phone: dto.phone },
      });
      if (existingPhone && existingPhone.id !== id) {
        throw new ConflictException(
          'This phone number is already linked to another account. Please use a different number.',
        );
      }
    }

    // ✅ Check email uniqueness before saving
    if (dto.email && dto.email.toLowerCase() !== user.email?.toLowerCase()) {
      const existingEmail = await this.userRepo.findOne({
        where: { email: dto.email.toLowerCase() },
      });
      if (existingEmail && existingEmail.id !== id) {
        throw new ConflictException(
          'This email is already linked to another account.',
        );
      }
      dto.email = dto.email.toLowerCase();
    }

    if (dto.password) dto.password = await bcrypt.hash(dto.password, 10);

    Object.assign(user, dto);
    const updated = await this.userRepo.save(user);

    // User.name/avatarUrl are the editable account fields, while comments,
    // Moments and the public identity surface intentionally render the
    // PERSONAL CommerceProfile. Keep both representations synchronized at
    // the write boundary so an edit cannot leave a stale actor name/photo.
    // Business/Hub/Agent/etc. profiles remain independent identities.
    if (dto.name !== undefined || dto.avatarUrl !== undefined || dto.bio !== undefined || dto.city !== undefined) {
      const personalProfile = await this.commerceProfiles
        .findForUserByType(id, CommerceProfileType.PERSONAL)
        .catch(() => null);
      if (personalProfile) {
        const publicFields: { displayName?: string; photoUrl?: string; bio?: string; location?: string } = {};
        if (dto.name !== undefined) publicFields.displayName = dto.name.trim();
        if (dto.avatarUrl !== undefined) publicFields.photoUrl = dto.avatarUrl;
        if (dto.bio !== undefined) publicFields.bio = dto.bio.trim();
        if (dto.city !== undefined) publicFields.location = dto.city.trim();
        await this.commerceProfiles
          .updatePublicFields(personalProfile.id, publicFields)
          .catch(() => {});
      }
    }

    return this.exclude(updated);
  }

  // Emergency account-recovery path for OTP delivery failures. This verifies
  // only the base Kentexa account; it does NOT approve NIDA/BRELA/KYC,
  // seller, agent, transport-provider or business verification.
  //
  // OTP material is invalidated at the same time so an old code cannot be
  // replayed after the admin override. Idempotent for an already-verified user.
  async adminVerifyAccount(id: number) {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user) throw new NotFoundException(`User #${id} not found`);

    if (!user.isVerified) {
      user.isVerified = true;
      user.otp = null;
      user.otpExpiry = null;
      user.otpAttempts = 0;
      await this.userRepo.save(user);
    }

    // Match the normal OTP-verification side effect: every verified account
    // should have a PERSONAL CommerceProfile. Failure is non-fatal here for
    // the same reason it is non-fatal in AuthService.verifyOtp().
    try {
      const existing = await this.commerceProfiles.findForUserByType(
        user.id,
        CommerceProfileType.PERSONAL,
      );
      if (!existing) {
        await this.commerceProfiles.createProfile({
          ownerId: user.id,
          type: CommerceProfileType.PERSONAL,
          displayName: user.name || `User ${user.id}`,
          usernameSeed: user.name || `user${user.id}`,
          photoUrl: user.avatarUrl,
        });
      }
    } catch {
      // Verification itself remains successful; existing admin/profile repair
      // tooling can recover a missing personal profile later.
    }

    return {
      message: user.isVerified
        ? 'Account verified successfully'
        : 'Account was already verified',
      user: this.exclude(user),
    };
  }

  async remove(id: number) {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user) throw new NotFoundException(`User #${id} not found`);
    // I2G: durable financial history (sales, payouts, wallets, invoices, orders, routing entries)
    // is RESTRICTed to its owner. A user who owns any of it is never hard-deleted; the caller
    // gets an explicit, actionable refusal instead of a raw foreign-key violation.
    const history = await this.userRepo.manager.query(
      `SELECT
         (SELECT count(*)::int FROM sale WHERE "sellerId" = $1) AS sales,
         (SELECT count(*)::int FROM payout WHERE "sellerId" = $1) AS payouts,
         (SELECT count(*)::int FROM wallet WHERE "userId" = $1) AS wallets,
         (SELECT count(*)::int FROM invoice WHERE "buyerId" = $1) AS invoices,
         (SELECT count(*)::int FROM "order" WHERE "sellerId" = $1) AS orders,
         (SELECT count(*)::int FROM classified_invoice_request WHERE "sellerId" = $1 OR "buyerId" = $1) AS "classifiedInvoiceRequests",
         (SELECT count(*)::int FROM money_routing_entry WHERE "targetUserId" = $1) AS "routingEntries"`,
      [id],
    );
    const h = history[0] ?? {};
    if (Object.values(h).some((n) => Number(n) > 0)) {
      throw new ConflictException({
        code: 'USER_HAS_FINANCIAL_HISTORY',
        message: 'USER_HAS_FINANCIAL_HISTORY',
        userId: id,
        history: h,
      });
    }
    await this.userRepo.remove(user);
    return { message: `User #${id} deleted successfully` };
  }
}
