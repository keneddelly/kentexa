import { Controller, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { AudienceCampaignRecoveryService } from './audience-campaign-recovery.service';

@Controller('audience-email-campaigns/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AudienceCampaignRecoveryController {
  constructor(private readonly recovery: AudienceCampaignRecoveryService) {}

  @Post('2/reconcile-stalled')
  reconcileStalled() {
    return this.recovery.classifyKnownStalledDeliveries();
  }
}
