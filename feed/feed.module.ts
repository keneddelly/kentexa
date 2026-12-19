/**
 * FeedModule — includes CVS engine + comments + universal engagements
 * Place at: src/feed/feed.module.ts
 */
import { Module } from '@nestjs/common';
import { RoleContextModule } from '../role-context/role-context.module';
import { BusinessModule } from '../business/business.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BusinessFeedItem } from '../business/entities/business-feed-item.entity';
import { Business } from '../business/entities/business.entity';
import { User } from '../users/entities/user.entity';
import { Classified } from '../classifieds/entities/classified.entity';
import { Product } from '../products/entities/products.entity';
import { ServiceAd } from '../services/entities/service-ad.entity';
import { TransportRoute } from '../transport/entities/transport-route.entity';
import { ProviderAvailability } from '../transport/entities/provider-availability.entity';
import { PostEngagement } from './entities/post-engagement.entity';
import { PostComment } from './entities/post-comment.entity';
import { PostCommentHelpfulVote } from './entities/post-comment-helpful-vote.entity';
import { Order } from '../orders/entities/order.entity';
import { CommerceProfile } from '../commerce-profiles/entities/commerce-profile.entity';
import { FeedService } from './feed.service';
import { PollService } from './poll.service';
import { SocialSafetyService } from './social-safety.service';
import { TopicsService } from './topics.service';
import { TodayService } from './today.service';
import { CommunitiesService } from './communities.service';
import { CommunitiesController } from './communities.controller';
import { CvsService } from './cvs.service';
import { FeedController } from './feed.controller';
import { FollowerDigestController } from './follower-digest.controller';
import { FollowerDigestService } from './follower-digest.service';
import {
  EngagementsController,
  CommentsController,
  EntityOwnerResolver,
} from './engagements.controller';
import {
  PurchaseVerificationService,
  AiSummaryProvider,
} from './comment-support.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AiModule } from '../ai/ai.module';
import { CommerceProfilesModule } from '../commerce-profiles/commerce-profiles.module';
import { ActivityModule } from '../activity/activity.module';
import { SearchModule } from '../search/search.module';
import { PostSuggestService } from './post-suggest.service';
import { HashtagService } from './hashtag.service';
import { HashtagsController } from './hashtags.controller';
import { MentionsController } from './mentions.controller';
import { LiveDiscussionsModule } from '../live-discussions/live-discussions.module';
import { MentionsService } from './mentions.service';
import { WriterWeekService } from './writer-week.service';
import { TraysService } from './trays.service';
import { PostViewsService } from './post-views.service';
import { PostViewsController } from './post-views.controller';
import { WriterWeekController, FeedTraysController } from './writer-week.controller';
import { WriterOutreachController } from './writer-outreach.controller';
import { WriterOutreachService } from './writer-outreach.service';
import { SeriesService } from './series.service';
import { SeriesEmailNotificationService } from './series-email-notification.service';
import { SeriesController } from './series.controller';
import { AudienceSubscribersController } from './audience-subscribers.controller';
import { AudienceSubscribersService } from './audience-subscribers.service';
import { AudienceEmailCampaignController, AudienceEmailUnsubscribeController } from './audience-email-campaign.controller';
import { AudienceEmailCampaignService } from './audience-email-campaign.service';
import { AudienceCampaignRecoveryController } from './audience-campaign-recovery.controller';
import { AudienceCampaignRecoveryService } from './audience-campaign-recovery.service';
import { AudienceSmtpTestController } from './audience-smtp-test.controller';
import { AudienceSmtpTestService } from './audience-smtp-test.service';
import { TopicsAdminController } from './topics-admin.controller';

@Module({
  imports: [
    RoleContextModule,
    LiveDiscussionsModule,
    BusinessModule,
    TypeOrmModule.forFeature([
      BusinessFeedItem,
      Business,
      Classified,
      Product,
      ServiceAd,
      TransportRoute,
      ProviderAvailability,
      User,
      PostEngagement,
      PostComment,
      PostCommentHelpfulVote,
      Order,
      CommerceProfile,
    ]),
    NotificationsModule,
    AiModule,
    CommerceProfilesModule,
    ActivityModule,
    SearchModule,
  ],
  controllers: [FollowerDigestController, FeedController, EngagementsController, CommentsController, CommunitiesController, HashtagsController, MentionsController, WriterWeekController, FeedTraysController, PostViewsController, SeriesController, AudienceSubscribersController, AudienceEmailCampaignController, AudienceEmailUnsubscribeController, AudienceCampaignRecoveryController, AudienceSmtpTestController, TopicsAdminController, WriterOutreachController],
  providers: [
    SeriesService,
    AudienceSubscribersService,
    AudienceEmailCampaignService,
    AudienceCampaignRecoveryService,
    AudienceSmtpTestService,
    SeriesEmailNotificationService,
    FollowerDigestService,
    WriterOutreachService,
    FeedService,
    CvsService,
    PollService,
    SocialSafetyService,
    TopicsService,
    TodayService,
    CommunitiesService,
    PostSuggestService,
    HashtagService,
    MentionsService,
    WriterWeekService,
    TraysService,
    PostViewsService,
    EntityOwnerResolver,
    PurchaseVerificationService,
    AiSummaryProvider,
  ],
  exports: [FeedService, CvsService, HashtagService],
})
export class FeedModule {}
