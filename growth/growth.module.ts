import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { GrowthController } from './growth.controller';
import { GrowthService } from './growth.service';

@Module({
  imports: [AuditLogModule],
  controllers: [GrowthController],
  providers: [GrowthService],
})
export class GrowthModule {}
