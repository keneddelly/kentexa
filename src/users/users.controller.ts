import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  ParseIntPipe,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from './entities/user.entity';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { CurrentRoleContext } from '../role-context/current-role-context.decorator';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import type { RoleContext } from '../role-context/role-context.types';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private usersService: UsersService) {}

  /**
   * Privacy (issue #365): "Taarifa za KenteXa" on or off, for the signed-in person only (an
   * admin cannot change someone else's choice).
   */
  @Patch('me/marketing')
  setMarketing(@Request() req, @Body('optOut') optOut: any) {
    if (typeof optOut !== 'boolean') throw new BadRequestException('Chagua ndiyo au hapana.');
    return this.usersService.setMarketingOptOut(req.user.id, optOut);
  }

  /** Recommendations: the signed-in person turns personalised suggestions on or off. */
  @Patch('me/personal-suggestions')
  setPersonalSuggestions(@Request() req, @Body('enabled') enabled: any) {
    if (typeof enabled !== 'boolean') throw new BadRequestException('Chagua ndiyo au hapana.');
    return this.usersService.setPersonalSuggestions(req.user.id, enabled);
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  create(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  @Get()
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  findAll() {
    return this.usersService.findAll();
  }

  // Admin-only lightweight lookup for assigning delegated operational permissions.
  @Get('admin/lookup')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  lookup(@Request() req) {
    return this.usersService.adminLookup(req.query?.q);
  }

  // Full user record — same owner-or-admin boundary as update() below.
  // (Anyone needing another user's public-facing info should go through a
  // dedicated public-profile endpoint, not this one.)
  // Security closure pass: the admin bypass previously read
  // requestingUser.role directly -- a legacy, last-writer-wins field that
  // tracks whatever the user was EVER last approved as, not their current
  // active session. An admin+seller account currently operating as seller
  // could still trip this bypass purely because the stale `role` column
  // happened to still say 'admin'. Now resolved from the current
  // RoleContext instead, same as every other operational gate in this pass.
  @UseGuards(RoleContextGuard)
  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const isAdmin =
      roleContext?.roleType === AccountRoleType.ADMIN ||
      roleContext?.roleType === AccountRoleType.MANAGER;
    const isOwnProfile = req.user?.id === id;

    if (!isAdmin && !isOwnProfile) {
      throw new ForbiddenException('You can only view your own profile');
    }

    return this.usersService.findOne(id);
  }

  // ✅ Users can update their own profile (name, phone)
  // Admins can update any user
  @UseGuards(RoleContextGuard)
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const isAdmin =
      roleContext?.roleType === AccountRoleType.ADMIN ||
      roleContext?.roleType === AccountRoleType.MANAGER;
    const isOwnProfile = req.user?.id === id;

    if (!isAdmin && !isOwnProfile) {
      throw new ForbiddenException('You can only update your own profile');
    }

    // Non-admins cannot change their own role
    if (!isAdmin && dto.role) {
      delete dto.role;
    }

    return this.usersService.update(id, dto);
  }

  // Emergency recovery for accounts stranded by OTP delivery failure.
  // ADMIN active context only: this bypasses OTP for the base account and
  // deliberately does not approve any separate identity/business verification.
  @UseGuards(RoleContextGuard)
  @Post(':id/admin-verify')
  adminVerifyAccount(
    @Param('id', ParseIntPipe) id: number,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    if (roleContext?.roleType !== AccountRoleType.ADMIN) {
      throw new ForbiddenException('Only an active admin can verify an account manually');
    }
    return this.usersService.adminVerifyAccount(id);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.remove(id);
  }
}
