import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

/**
 * Durable link between one order line and the exact stock deduction that
 * fulfilled it. Schema foundation only: existing order/inventory flows do
 * not write this table until the transactional allocation service is enabled.
 */
export enum PosStockAllocationMode {
  LEGACY_SHARED = 'legacy_shared',
  LOCATION_MANAGED = 'location_managed',
}

export enum PosStockAllocationStatus {
  ACTIVE = 'active',
  REVERSAL_PENDING = 'reversal_pending',
  REVERSED = 'reversed',
}

@Entity('pos_stock_allocation')
export class PosStockAllocation {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  orderId: number;

  @Column({ type: 'int' })
  productId: number;

  @Column({ type: 'varchar', length: 24 })
  stockMode: PosStockAllocationMode;

  @Column({ type: 'int', nullable: true })
  stockLocationId: number | null;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ type: 'int' })
  deductionMovementId: number;

  @Column({ type: 'int', nullable: true })
  reversalMovementId: number | null;

  @Column({ type: 'varchar', length: 24, default: PosStockAllocationStatus.ACTIVE })
  status: PosStockAllocationStatus;

  @Column({ type: 'timestamptz', nullable: true })
  reversedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  reversalError: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
