import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { EsterAccountCompletionService } from './ester-account-completion.service';
import { GuideController } from './guide.controller';
import { GuideService } from './guide.service';
import { EsterDiscoveryService } from './ester-discovery.service';
import { EsterIntentService } from './ester-intent.service';
import { AiModule } from '../ai/ai.module';
import { ProductsModule } from '../products/products.module';
import { ClassifiedsModule } from '../classifieds/classifieds.module';
import { ServicesModule } from '../services/services.module';
import { SearchModule } from '../search/search.module';
import { CommerceProfilesModule } from '../commerce-profiles/commerce-profiles.module';
import { BusinessModule } from '../business/business.module';

@Module({
  imports: [NotificationsModule, AiModule, ProductsModule, ClassifiedsModule, ServicesModule, SearchModule, CommerceProfilesModule, BusinessModule],
  controllers: [GuideController],
  providers: [GuideService, EsterAccountCompletionService, EsterDiscoveryService, EsterIntentService],
  exports: [GuideService],
})
export class GuideModule {}
