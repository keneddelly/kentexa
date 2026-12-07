import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BehaviourEvent } from './entities/behaviour-event.entity';
import { BehaviourDailySummary } from './entities/behaviour-daily-summary.entity';
import { BehaviourService } from './behaviour.service';
import { BehaviourController } from './behaviour.controller';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([BehaviourEvent, BehaviourDailySummary])],
  controllers: [BehaviourController],
  providers: [BehaviourService],
  exports: [BehaviourService],
})
export class BehaviourModule {}
