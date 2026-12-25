import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryMovement } from './entities/inventory-movement.entity';
import { PosOutlet } from './entities/pos-outlet.entity';
import { PosStockLocation } from './entities/pos-stock-location.entity';
import { PosStockBalance } from './entities/pos-stock-balance.entity';
import { PosStockAllocation } from './entities/pos-stock-allocation.entity';
import { InventoryService } from './inventory.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [TypeOrmModule.forFeature([InventoryMovement, PosOutlet, PosStockLocation, PosStockBalance, PosStockAllocation]), NotificationsModule],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
