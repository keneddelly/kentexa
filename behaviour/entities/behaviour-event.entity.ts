import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Behaviour events (spec: docs/KENTEXA_RECOMMENDATIONS_SPEC.md, approved 2026-12-07).
 * What people look at (VIEW) and search for (SEARCH). Kept apart from the immutable
 * activity_event table so these raw events can be purged after 90 days, while audit
 * events stay forever. Guests carry a visitorId from the browser; signed-in people carry
 * userId. Never store anything typed beyond the search text itself.
 */
@Entity('behaviour_event')
@Index('IDX_behaviour_event_created', ['createdAt'])
export class BehaviourEvent {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 10 })
  kind: string; // 'VIEW' | 'SEARCH'

  @Column({ type: 'varchar', length: 20, nullable: true })
  targetType: string | null; // profile | product | service | classified | post | community

  @Column({ type: 'int', nullable: true })
  targetId: number | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  query: string | null;

  @Column({ type: 'int', nullable: true })
  resultCount: number | null;

  @Column({ type: 'int', nullable: true })
  userId: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  visitorId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
