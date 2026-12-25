import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Order } from './order.entity';

/**
 * Durable identity for a marketplace cart submission.
 * Written by OrdersService for keyed marketplace checkout retries and recovery.
 */
export enum CheckoutRequestStatus {
  PROCESSING = 'processing',
  PARTIAL = 'partial',
  COMPLETED = 'completed',
}

@Entity('checkout_request')
@Index('UQ_checkout_request_buyer_key', ['buyerId', 'checkoutKey'], { unique: true })
@Index('IDX_checkout_request_status_updated', ['status', 'updatedAt'])
export class CheckoutRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'buyerId' })
  buyer: User;

  @Column({ type: 'int' })
  buyerId: number;

  @Column({ type: 'varchar', length: 64 })
  checkoutKey: string;

  /** SHA-256 of normalized order-affecting request inputs; always server-generated. */
  @Column({ type: 'varchar', length: 64 })
  payloadHash: string;

  @Column({ type: 'varchar', length: 24, default: CheckoutRequestStatus.PROCESSING })
  status: CheckoutRequestStatus;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

/**
 * One durable result per cart line, preserving checkout's existing partial
 * completion contract. A line may be retried only under its parent request's
 * matching payload hash and a controlled state transition.
 */
export enum CheckoutRequestLineStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  CREATED = 'created',
  FAILED = 'failed',
}

@Entity('checkout_request_line')
@Index('UQ_checkout_request_line_index', ['checkoutRequestId', 'lineIndex'], { unique: true })
@Index('IDX_checkout_request_line_status', ['status', 'updatedAt'])
export class CheckoutRequestLine {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => CheckoutRequest, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'checkoutRequestId' })
  checkoutRequest: CheckoutRequest;

  @Column({ type: 'int' })
  checkoutRequestId: number;

  @Column({ type: 'int' })
  lineIndex: number;

  /** Stable server-side identity of the normalized cart line. */
  @Column({ type: 'varchar', length: 64 })
  lineHash: string;

  @Column({ type: 'varchar', length: 24, default: CheckoutRequestLineStatus.PENDING })
  status: CheckoutRequestLineStatus;

  /** Per-attempt ownership token; prevents a stale worker completing a reclaimed line. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  claimToken: string | null;

  @ManyToOne(() => Order, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'orderId' })
  order: Order | null;

  @Column({ type: 'int', nullable: true })
  orderId: number | null;

  /** Safe machine-readable failure classification; never store raw provider errors. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  errorCode: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
