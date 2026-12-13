import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Request,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { ProfileService } from '../profile/profile.service';
import { RegisterPhoneDto, RegisterEmailDto, RegisterDto } from './dto/register.dto';
import {
  VerifyOtpDto,
  ResendOtpDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from './dto/otp.dto';
import { LoginDto } from './dto/login.dto';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { RoleContext } from '../role-context/role-context.types';

/** The KenteXa native app marks its requests with this header (#422 N0). */
export const APP_CLIENT_HEADER = 'x-kentexa-client';
export const APP_REFRESH_HEADER = 'x-kentexa-refresh';
export const isAppClient = (req: any) => String(req?.headers?.[APP_CLIENT_HEADER] || '').toLowerCase() === 'app';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private profileService: ProfileService,
  ) {}

  private writeRefreshCookie(res: Response, activeContext?: RoleContext) {
    if (!activeContext) return;
    const credential = this.authService.issueRefreshCredential(activeContext);
    res.cookie('kx_refresh', credential, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax',
      path: '/auth', maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    // Native app (#422 N0): it has no browser cookie jar, so the same refresh credential goes in a
    // response header it keeps in the phone's secure storage. Only when the app asks for it.
    if (isAppClient((res as any).req)) res.setHeader(APP_REFRESH_HEADER, credential);
  }

  private refreshFromRequest(req: any): string | undefined {
    if (isAppClient(req)) {
      const fromApp = String(req.headers?.[APP_REFRESH_HEADER] || '').trim();
      if (fromApp) return fromApp;
    }
    const entry = String(req.headers?.cookie || '').split(';').map((s) => s.trim())
      .find((s) => s.startsWith('kx_refresh='));
    return entry?.slice('kx_refresh='.length);
  }

  // Register with phone
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('register/phone')
  registerPhone(@Body() body: RegisterPhoneDto) {
    return this.authService.registerWithPhone(body);
  }

  // Register with email
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('register/email')
  registerEmail(@Body() body: RegisterEmailDto) {
    return this.authService.registerWithEmail(body);
  }

  // Legacy register (supports both)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('register')
  register(@Body() body: RegisterDto) {
    return this.authService.register(body);
  }

  // Buying without signing up first (owner 2026-11-10): the account is made from the phone at checkout.
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('checkout-phone')
  checkoutPhone(@Body() body: any) {
    return this.authService.checkoutPhone(body || {});
  }

  // Verify OTP (phone or email)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 3600000 } })
  @Post('verify-otp')
  async verifyOtp(@Body() body: VerifyOtpDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.verifyOtp(body.identifier, body.otp);
    this.writeRefreshCookie(res, result.activeContext);
    return result;
  }

  // Resend OTP — throttled tighter since it costs a real SMS/email send
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('resend-otp')
  resendOtp(@Body() body: ResendOtpDto) {
    return this.authService.resendOtp(body.identifier);
  }

  // Login (phone or email) — the 5-attempts-per-account lockout inside
  // AuthService is the real anti-brute-force control; this is defense in
  // depth against spraying attempts across many different accounts.
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 3600000 } })
  @Post('login')
  async login(@Body() body: LoginDto, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    const id = body.identifier || body.phone || body.email || '';
    const result = await this.authService.login(
      id,
      body.password,
      this.requestMetadata(req, body.deviceId),
    );
    this.writeRefreshCookie(res, result.activeContext);
    return result;
  }

  // Ingia kwa Google / Facebook (owner 2026-11-17). Which buttons to show: only providers with keys.
  @Get('social/config')
  socialConfig() {
    return this.authService.socialProviders();
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 3600000 } })
  @Post('social')
  async social(@Body() body: any, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    const result: any = await this.authService.socialLogin(body || {}, this.requestMetadata(req, body?.deviceId));
    if (result?.activeContext) this.writeRefreshCookie(res, result.activeContext);
    return result;
  }

  // Costs a real SMS: same limit as resend-otp.
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('social/phone')
  socialPhone(@Body() body: any) {
    return this.authService.socialPhone(body || {});
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 3600000 } })
  @Post('social/verify')
  async socialVerify(@Body() body: any, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    const result: any = await this.authService.socialVerify(body || {}, this.requestMetadata(req, body?.deviceId));
    this.writeRefreshCookie(res, result?.activeContext);
    return result;
  }

  // Add a phone later (owner 2026-11-17): features that need a phone ask for it first.
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('phone/start')
  addPhoneStart(@Request() req: any, @Body('phone') phone: unknown) {
    return this.authService.addPhoneStart(req.user.id, phone);
  }

  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 3600000 } })
  @Post('phone/confirm')
  addPhoneConfirm(@Request() req: any, @Body() body: any) {
    return this.authService.addPhoneConfirm(req.user.id, body || {});
  }

  // Add an email later (owner approved 2026-12-13): a verified address gets the notifications.
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('email/start')
  addEmailStart(@Request() req: any, @Body('email') email: unknown) {
    return this.authService.addEmailStart(req.user.id, email);
  }

  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 3600000 } })
  @Post('email/confirm')
  addEmailConfirm(@Request() req: any, @Body() body: any) {
    return this.authService.addEmailConfirm(req.user.id, body || {});
  }

  @UseGuards(JwtAuthGuard)
  @Post('city')
  setCity(@Request() req: any, @Body('city') city: unknown) {
    return this.authService.setCity(req.user.id, city);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get('me')
  getMe(@Request() req: any, @Res({ passthrough: true }) res: Response) {
    // Existing signed-in clients receive the new refresh credential on
    // their next successful context restoration, without changing identity.
    this.writeRefreshCookie(res, req.roleContext as RoleContext);
    return this.authService.getCurrentUser(req.roleContext as RoleContext);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get('roles')
  getRoles(@Request() req: any) {
    return this.authService.getAvailableRoles(req.roleContext.userId);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post('switch-role')
  async switchRole(
    @Body() body: { accountRoleId: number; deviceId?: string },
    @Request() req: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.switchRole(
      req.user,
      req.roleContext as RoleContext,
      Number(body.accountRoleId),
      this.requestMetadata(req, body.deviceId),
    );
    this.writeRefreshCookie(res, result.activeContext);
    return result;
  }

  @Post('refresh')
  async refresh(@Req() req: any, @Res({ passthrough: true }) res: Response) {
    const credential = this.refreshFromRequest(req);
    if (!credential) throw new UnauthorizedException('Refresh credential missing');
    const result = await this.authService.refresh(credential);
    // Owner 2026-11-16: a fresh 7-day cookie on every renewal, so an active person is never signed out.
    this.writeRefreshCookie(res, result.activeContext);
    return result;
  }

  @Post('logout')
  async logout(@Req() req: any, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.logoutWithCredential(
      this.refreshFromRequest(req), req.headers?.authorization,
    );
    res.clearCookie('kx_refresh', { path: '/auth', sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' });
    return result;
  }

  // Forgot password — costs a real SMS/email send
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('forgot-password')
  forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authService.forgotPassword(body.identifier);
  }

  // Futa akaunti (owner 2026-11-10): a code to the account's own phone, then delete.
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('delete-account/request')
  requestAccountDeletion(@Request() req) {
    return this.authService.requestAccountDeletion(req.user.id);
  }

  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('delete-account/confirm')
  confirmAccountDeletion(@Request() req, @Body() body: any) {
    return this.authService.confirmAccountDeletion(req.user.id, body?.code);
  }

  // Get current user profile
  @UseGuards(JwtAuthGuard)
  @Get('profile')
  async getProfile(@Request() req) {
    const user = req.user;
    const roleEntities = await this.profileService.getRoleEntities(user.id);
    return {
      id: user.id,
      phone: user.phone,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl || null,
      kentexaId: user.kentexaId,
      role: user.role,
      createdAt: user.createdAt,
      // Store / seller branding
      storeName: user.storeName || null,
      storeTagline: user.storeTagline || null,
      storeDescription: user.storeDescription || null,
      bio: user.bio || null,
      city: user.city || null,
      logo: user.logo || null,
      coverImage: user.coverImage || null,
      storeWhatsApp: user.storeWhatsApp || null,
      businessLocation: user.businessLocation || null,
      isOfficialStore: user.isOfficialStore || false,
      isVerified: user.isVerified || false,
      // Privacy (issue #365): the person's own news-and-offers choice, for Settings.
      marketingOptOut: !!user.marketingOptOut,
      // Stats
      rating: user.rating || 0,
      reviewsCount: user.reviewsCount || 0,
      followersCount: user.followersCount || 0,
      completedOrders: user.completedOrders || 0,
      reputationScore: user.reputationScore || 0,
      activeRoles: user.activeRoles || [],
      serviceProvider: roleEntities.serviceProvider || null,
    };
  }

  // Reset password
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('reset-password')
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(
      body.identifier,
      body.otp,
      body.newPassword,
    );
  }

  private requestMetadata(req: any, deviceId?: string) {
    return {
      deviceId,
      userAgent: req?.headers?.['user-agent'],
      ip: req?.ip || req?.socket?.remoteAddress,
    };
  }
}
