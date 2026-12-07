import { Column, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * One row per person (or guest) per UTC day, built from raw behaviour_event rows
 * (recommendations spec §5). Kept longer than the raw events. Recomputable inside the
 * 90-day window. subjectKey is 'u:<userId>' for people and 'v:<visitorId>' for guests.
 */
@Entity('behaviour_daily_summary')
@Index('UQ_behaviour_daily_summary_day_subject', ['day', 'subjectKey'], { unique: true })
export class BehaviourDailySummary {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date' })
  day: string; // YYYY-MM-DD (UTC)

  @Column({ type: 'varchar', length: 40 })
  subjectKey: string;

  @Column({ type: 'int', nullable: true })
  userId: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  visitorId: string | null;

  @Column({ type: 'int', default: 0 })
  viewCount: number;

  /** { "profile": 4, "product": 1 } */
  @Column({ type: 'jsonb', default: {} })
  kinds: Record<string, number>;

  /** { "12": 3, "40": 1 } — profile id -> views that day */
  @Column({ type: 'jsonb', default: {} })
  profileViews: Record<string, number>;

  /** Commerce profile ids this person followed that day (people only) */
  @Column({ type: 'jsonb', default: [] })
  followedProfiles: number[];

  /** Community ids this person joined (became active member) that day (people only) */
  @Column({ type: 'jsonb', default: [] })
  joinedCommunities: number[];

  /** { "kilimo": 2 } — search text -> times searched (top 50 per day) */
  @Column({ type: 'jsonb', default: {} })
  searchCounts: Record<string, number>;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
