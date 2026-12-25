import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index,
} from 'typeorm';

export enum OrderReturnStatus {
  REQUESTED = 'requested',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  IN_TRANSIT = 'in_transit',
  RECEIVED = 'received',
  INSPECTED = 'inspected',
  CLOSED = 'closed',
}

export enum OrderReturnDisposition {
  PENDING = 'pending',
  RESTOCK = 'restock',
  QUARANTINE = 'quarantine',
  MISSING = 'missing',
}

@Entity('order_return')
@Index('UQ_order_return_request_key', ['buyerId', 'requestKey'], { unique: true })
@Index('IDX_order_return_order_status', ['orderId', 'status'])
export class OrderReturn {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  orderId: number;

  @Column({ type: 'int', nullable: true })
  parcelId: number | null;

  @Column({ type: 'int' })
  buyerId: number;

  @Column({ type: 'int' })
  sellerId: number;

  @Column({ type: 'uuid' })
  requestKey: string;

  @Column({ type: 'varchar', length: 500 })
  reason: string;

  @Column({ type: 'varchar', length: 24, default: OrderReturnStatus.REQUESTED })
  status: OrderReturnStatus;

  // Explicit review decision is persisted independently of lifecycle status so
  // a closed rejection never consumes the buyer's returnable quantity.
  @Column({ type: 'boolean', default: false })
  reviewApproved: boolean;

  @Column({ type: 'int', nullable: true })
  reviewedByUserId: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  reviewNote: string | null;

  @Column({ type: 'int', nullable: true })
  receivedByUserId: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  receivedAt: Date | null;

  @Column({ type: 'int', nullable: true })
  inspectedByUserId: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  inspectedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  inspectionNote: string | null;

  @Column({ type: 'int', nullable: true })
  closedByUserId: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('order_return_item')
@Index('UQ_order_return_item_return_product', ['returnId', 'productId'], { unique: true })
export class OrderReturnItem {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  returnId: number;

  @Column({ type: 'int' })
  productId: number;

  @Column({ type: 'int' })
  quantity: number;

  // Snapshot of the stock location consumed by the original checkout allocation.
  @Column({ type: 'int', nullable: true })
  originalStockLocationId: number | null;

  @Column({ type: 'varchar', length: 24, default: OrderReturnDisposition.PENDING })
  disposition: OrderReturnDisposition;

  @Column({ type: 'text', nullable: true })
  inspectionNote: string | null;

  @Column({ type: 'int', nullable: true })
  inventoryMovementId: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('order_return_custody_event')
@Index('UQ_order_return_custody_operation', ['returnId', 'operationKey'], { unique: true })
@Index('IDX_order_return_custody_recorded', ['returnId', 'recordedAt'])
export class OrderReturnCustodyEvent {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  returnId: number;

  @Column({ type: 'varchar', length: 48 })
  eventKind: string;

  @Column({ type: 'varchar', length: 128 })
  operationKey: string;

  @Column({ type: 'varchar', length: 24, nullable: true })
  fromCustodianType: string | null;

  @Column({ type: 'int', nullable: true })
  fromCustodianId: number | null;

  @Column({ type: 'varchar', length: 24, nullable: true })
  toCustodianType: string | null;

  @Column({ type: 'int', nullable: true })
  toCustodianId: number | null;

  @Column({ type: 'int' })
  actorUserId: number;

  @Column({ type: 'varchar', length: 32 })
  actorRoleType: string;

  @Column({ type: 'int', nullable: true })
  hubId: number | null;

  @Column({ type: 'int', nullable: true })
  transportAssignmentId: number | null;

  @Column({ type: 'int', nullable: true })
  returnTransportAssignmentId: number | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  evidenceRef: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  recordedAt: Date;
}
