import { LiveDiscussionsService } from './live-discussions.service';

// Owner approved 2026-12-16: discussions start and end by their times, without anyone pressing a button.
describe('live discussion clock', () => {
  it('starts an upcoming discussion whose start time has come, and ends one whose end time has passed', async () => {
    const calls: { sql: string; params?: any[] }[] = [];
    const db: any = {
      query: jest.fn(async (sql: string, params?: any[]) => {
        calls.push({ sql, params });
        if (sql.includes("status = 'upcoming' AND \"startsAt\"")) return [{ id: 1, postId: 10 }];
        if (sql.includes("status IN ('upcoming', 'active')")) return [{ id: 2, postId: 20 }];
        return [];
      }),
    };
    const room: any = { announceDetails: jest.fn() };
    const service = new LiveDiscussionsService(db, undefined, room);
    await service.tickClock();
    expect(calls.some((c) => c.sql.includes("SET status = 'active'") && c.params?.[0]?.[0] === 1)).toBe(true);
    expect(calls.some((c) => c.sql.includes("SET status = 'ended'") && c.params?.[0]?.[0] === 2)).toBe(true);
    expect(room.announceDetails).toHaveBeenCalledWith(10);
    expect(room.announceDetails).toHaveBeenCalledWith(20);
  });

  it('does nothing when no discussion is due, and never throws', async () => {
    const db: any = { query: jest.fn(async () => []) };
    const service = new LiveDiscussionsService(db);
    await expect(service.tickClock()).resolves.toBeUndefined();
    expect(db.query.mock.calls.some(([sql]: any[]) => sql.includes('UPDATE'))).toBe(false);
  });

  it('refuses comments once a discussion has ended', async () => {
    const db: any = { query: jest.fn(async () => [{ isLocked: false, status: 'ended' }]) };
    const service = new LiveDiscussionsService(db);
    expect(await service.isPostLocked(10)).toBe(true);
  });
});
