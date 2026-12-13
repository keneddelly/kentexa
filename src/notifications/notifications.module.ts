import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { InAppNotificationService } from './in-app-notification.service';
import { PushService } from './push.service';
import { NotificationController } from './notification.controller';
import { Notification } from './entities/notification.entity';
import { PushSubscription } from './entities/push-subscription.entity';
import { DevicePushToken } from './entities/device-push-token.entity';
import { MailModule } from '../mail/mail.module';
import { SmsModule } from '../sms/sms.module';
import { EmailDigestService } from './email-digest.service';
import { EmailDigestController } from './email-digest.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notification, PushSubscription, DevicePushToken]),
    MailModule,
    SmsModule,
  ],
  controllers: [NotificationController, EmailDigestController],
  providers: [NotificationsService, InAppNotificationService, PushService, EmailDigestService],
  exports: [NotificationsService, InAppNotificationService, PushService],
})
export class NotificationsModule {}
