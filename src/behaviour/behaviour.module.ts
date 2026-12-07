import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BehaviourEvent } from './entities/behaviour-event.entity';
import { BehaviourService } from './behaviour.service';
import { BehaviourController } from './behaviour.controller';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([BehaviourEvent])],
  controllers: [BehaviourController],
  providers: [BehaviourService],
  exports: [BehaviourService],
})
export class BehaviourModule {}
