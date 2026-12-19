import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { AiModule } from '../ai/ai.module';
import { SearchController } from './search.controller';
import { VectorSchemaService } from './vector-schema.service';
import { SearchIndexService } from './search-index.service';
import { SearchBackfillService } from './search-backfill.service';
import { UnifiedSearchService } from './unified-search.service';
import { Product } from '../products/entities/products.entity';
import { Classified } from '../classifieds/entities/classified.entity';
import { ServiceAd } from '../services/entities/service-ad.entity';
import { CommerceProfile } from '../commerce-profiles/entities/commerce-profile.entity';
import { BusinessFeedItem } from '../business/entities/business-feed-item.entity';
import { TransportRoute } from '../transport/entities/transport-route.entity';

@Module({
  imports: [
    AiModule,
    TypeOrmModule.forFeature([Product, Classified, ServiceAd, CommerceProfile, BusinessFeedItem, TransportRoute]),
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60000, limit: 100 }]),
  ],
  controllers: [SearchController],
  providers: [VectorSchemaService, SearchIndexService, SearchBackfillService, UnifiedSearchService],
  exports: [SearchIndexService, UnifiedSearchService],
})
export class SearchModule {}
