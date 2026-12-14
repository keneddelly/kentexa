import { LiveDiscussionsService } from './live-discussions.service';

describe('locked live discussion takes no comments (owner approved 2026-12-14)', () => {
  it('reports a locked post as locked, and an unlocked or unknown post as open', async () => {
    const rows: Record<number, any[]> = { 1: [{ isLocked: true }], 2: [{ isLocked: false }] };
    const db: any = { query: jest.fn(async (_sql: string, [postId]: any[]) => rows[postId] || []) };
    const service = new LiveDiscussionsService(db);
    expect(await service.isPostLocked(1)).toBe(true);
    expect(await service.isPostLocked(2)).toBe(false);
    expect(await service.isPostLocked(3)).toBe(false);
  });

  it('fails open when the lookup itself fails, so ordinary comments keep working', async () => {
    const db: any = { query: jest.fn(async () => { throw new Error('db down'); }) };
    const service = new LiveDiscussionsService(db);
    expect(await service.isPostLocked(1)).toBe(false);
  });
});
