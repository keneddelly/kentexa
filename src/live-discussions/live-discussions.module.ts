import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.module';
import { LiveDiscussionsController } from './live-discussions.controller';
import { LiveDiscussionsService } from './live-discussions.service';

@Module({
  imports: [ActivityModule],
  controllers: [LiveDiscussionsController],
  providers: [LiveDiscussionsService],
  exports: [LiveDiscussionsService],
})
export class LiveDiscussionsModule {}
