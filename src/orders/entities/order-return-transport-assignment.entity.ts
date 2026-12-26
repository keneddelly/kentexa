import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

export enum OrderReturnTransportStatus {
  OFFERED = 'offered',
  ACCEPTED = 'accepted',
  DECLINED = 'declined',
  COLLECTED = 'collected',
  IN_TRANSIT = 'in_transit',
  DELIVERED = 'delivered',
  CANCELLED = 'cancelled',
}

/**
 * Reverse logistics is deliberately separate from outbound TransportAssignment:
 * a return starts in buyer custody and must not inherit outbound hub/parcel gates.
 * Each offer is retained as history; a partial unique index permits only one
 * live assignment for a return at a time.
 */
@Entity('order_return_transport_assignment')
@Index('IDX_order_return_transport_return', ['returnId', 'createdAt'])
export class OrderReturnTransportAssignment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  returnId: number;

  @Column({ type: 'int' })
  providerId: number;

  @Column({ type: 'int', nullable: true })
  hubId: number | null;

  @Column({ type: 'int' })
  assignedByUserId: number;

  @Column({ type: 'varchar', length: 24, default: OrderReturnTransportStatus.OFFERED })
  status: OrderReturnTransportStatus;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  collectionEvidenceRef: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  deliveryEvidenceRef: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  acceptedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  collectedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  deliveredAt: Date | null;

  @Column({ type: 'int', nullable: true })
  cancelledByUserId: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
