import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { EsterAccountCompletionService } from './ester-account-completion.service';
import { GuideController } from './guide.controller';
import { GuideService } from './guide.service';

@Module({
  imports: [NotificationsModule],
  controllers: [GuideController],
  providers: [GuideService, EsterAccountCompletionService],
  exports: [GuideService],
})
export class GuideModule {}
