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
import { OperationalWorkspace } from '../../business/entities/operational-workspace.entity';

export enum PosOutletStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
}

/**
 * A physical operating location inside one authorized OperationalWorkspace.
 * This is intentionally distinct from Business identity and from workspace
 * authorization: access still comes from the authenticated workspace role.
 */
@Entity('pos_outlet')
@Index('IDX_pos_outlet_workspace_status', ['workspaceId', 'status'])
@Index('UQ_pos_outlet_workspace_code', ['workspaceId', 'code'], { unique: true })
@Index('UQ_pos_outlet_default_per_workspace', ['workspaceId'], {
  unique: true,
  where: '"isDefault" = true',
})
export class PosOutlet {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => OperationalWorkspace, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'workspaceId' })
  workspace: OperationalWorkspace;

  @Column({ type: 'int' })
  workspaceId: number;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 32 })
  code: string;

  @Column({ type: 'boolean', default: false })
  isDefault: boolean;

  @Column({ type: 'varchar', length: 16, default: PosOutletStatus.ACTIVE })
  status: PosOutletStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  region: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  district: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
