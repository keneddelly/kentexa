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
import { Product } from '../../products/entities/products.entity';
import { PosStockLocation } from './pos-stock-location.entity';

/**
 * Quantity of one Product held at one POS stock location.
 * Rows are created only by the transactional inventory workflow. The
 * Product.stock compatibility total remains authoritative until the
 * location-aware workflow is enabled for a seller and reconciled.
 */
@Entity('pos_stock_balance')
@Index('UQ_pos_stock_balance_product_location', ['productId', 'stockLocationId'], { unique: true })
@Index('IDX_pos_stock_balance_location', ['stockLocationId'])
export class PosStockBalance {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product: Product;

  @Column({ type: 'int' })
  productId: number;

  @ManyToOne(() => PosStockLocation, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'stockLocationId' })
  stockLocation: PosStockLocation;

  @Column({ type: 'int' })
  stockLocationId: number;

  @Column({ type: 'int', default: 0 })
  quantity: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
