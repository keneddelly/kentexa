import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

export type ListingType = 'classified' | 'service';

/** One row per listing per UTC day: total views and unique viewers. */
@Entity('listing_daily_stat')
@Unique('UQ_listing_daily_stat', ['listingType', 'listingId', 'day'])
export class ListingDailyStat {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 16 })
  listingType: ListingType;

  @Column({ type: 'int' })
  listingId: number;

  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'int', default: 0 })
  views: number;

  @Column({ type: 'int', default: 0 })
  uniqueViews: number;
}

/** Who has already been counted as a unique viewer of a listing on a day (one row each). */
@Entity('listing_view_seen')
@Unique('UQ_listing_view_seen', ['listingType', 'listingId', 'day', 'subjectKey'])
export class ListingViewSeen {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 16 })
  listingType: ListingType;

  @Column({ type: 'int' })
  listingId: number;

  @Column({ type: 'date' })
  day: string;

  /** "u:<userId>" for signed-in people, "v:<visitorId>" for guests. */
  @Column({ type: 'varchar', length: 80 })
  subjectKey: string;
}
