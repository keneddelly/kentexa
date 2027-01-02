import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { ActiveRoleGuard } from '../role-context/active-role.guard';
import { RequireActiveRole } from '../role-context/require-active-role.decorator';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import { CurrentRoleContext } from '../role-context/current-role-context.decorator';
import type { RoleContext } from '../role-context/role-context.types';
import { SuperAgentCashRemittanceService } from './super-agent-cash-remittance.service';

/**
 * Native/web office cash view. The active role context supplies the office ID;
 * no caller-controlled office ID is accepted on this route.
 */
@Controller('super-agents')
@UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
@RequireActiveRole(AccountRoleType.SUPER_AGENT)
export class SuperAgentOfficeCashController {
  constructor(private readonly remittances: SuperAgentCashRemittanceService) {}

  @Get('cash-reconciliation')
  getMyCashReconciliation(@CurrentRoleContext() roleContext: RoleContext) {
    return this.remittances.getOfficeReconciliation(roleContext);
  }
}
