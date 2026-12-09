import { Global, Module } from '@nestjs/common';
import { ListingStatsController } from './listing-stats.controller';
import { ListingStatsService } from './listing-stats.service';

@Global()
@Module({
  controllers: [ListingStatsController],
  providers: [ListingStatsService],
  exports: [ListingStatsService],
})
export class ListingStatsModule {}
