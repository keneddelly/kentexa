import { Controller, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { AudienceSmtpTestService } from './audience-smtp-test.service';

@Controller('audience-email-campaigns')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AudienceSmtpTestController {
  constructor(private readonly smtpTest: AudienceSmtpTestService) {}

  // Fixed, allow-listed recipient. No request body can change the destination.
  @Post('admin/test-smtp')
  sendTest() {
    return this.smtpTest.sendApprovedTest();
  }
}
