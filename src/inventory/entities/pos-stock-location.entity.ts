import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { PosOutlet } from './pos-outlet.entity';

export enum PosStockLocationType {
  SELLING_FLOOR = 'selling_floor',
  BACK_STORE = 'back_store',
  WAREHOUSE = 'warehouse',
}

export enum PosStockLocationStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
}

/**
 * A stock-holding area within an outlet. This is a location identity only:
 * product.stock remains the authoritative shared quantity until the
 * separately tested per-location balance and transfer workflow is introduced.
 */
@Entity('pos_stock_location')
@Index('IDX_pos_stock_location_outlet_status', ['outletId', 'status'])
@Index('UQ_pos_stock_location_outlet_code', ['outletId', 'code'], { unique: true })
export class PosStockLocation {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => PosOutlet, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'outletId' })
  outlet: PosOutlet;

  @Column({ type: 'int' })
  outletId: number;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 32 })
  code: string;

  @Column({ type: 'varchar', length: 24, default: PosStockLocationType.SELLING_FLOOR })
  type: PosStockLocationType;

  @Column({ type: 'varchar', length: 16, default: PosStockLocationStatus.ACTIVE })
  status: PosStockLocationStatus;

  @Column({ type: 'boolean', default: true })
  isDefault: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
