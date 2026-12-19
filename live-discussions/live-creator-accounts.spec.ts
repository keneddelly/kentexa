import { NotFoundException } from '@nestjs/common';
import { LiveDiscussionsService } from './live-discussions.service';

// Owner 2026-12-15: an approval is saved only against a real account, picked by name or phone.
describe('live creator approval uses real accounts only', () => {
  it('refuses to approve an id that is not an account, and saves nothing', async () => {
    const db: any = { query: jest.fn(async (sql: string) => (sql.includes('public."user"') ? [] : [])) };
    const service = new LiveDiscussionsService(db);
    await expect(service.setCreatorApproval(255712000000, true, 1)).rejects.toBeInstanceOf(NotFoundException);
    expect(db.query.mock.calls.some(([sql]: any[]) => sql.includes('live_creator_approval'))).toBe(false);
  });

  it('approves a real account by its own id', async () => {
    const db: any = { query: jest.fn(async (sql: string) => (sql.includes('public."user"') ? [{ id: 42 }] : [])) };
    const service = new LiveDiscussionsService(db);
    await service.setCreatorApproval(42, true, 1);
    const insert = db.query.mock.calls.find(([sql]: any[]) => sql.includes('INSERT INTO public.live_creator_approval'));
    expect(insert[1]).toEqual([42, 1]);
  });

  it('revoking still works when the account no longer exists', async () => {
    const db: any = { query: jest.fn(async () => []) };
    const service = new LiveDiscussionsService(db);
    await expect(service.setCreatorApproval(42, false, 1)).resolves.toEqual({ userId: 42, approved: false });
  });

  it('searches accounts by name or phone, and not for a one-letter query', async () => {
    const db: any = { query: jest.fn(async () => [{ id: 42, name: 'Asha', phone: '0712000000' }]) };
    const service = new LiveDiscussionsService(db);
    expect(await service.findUsersForApproval('a')).toEqual([]);
    expect(db.query).not.toHaveBeenCalled();
    expect(await service.findUsersForApproval(' as ')).toEqual([{ id: 42, name: 'Asha', phone: '0712000000' }]);
    expect(db.query.mock.calls[0][1]).toEqual(['%as%']);
  });
});
