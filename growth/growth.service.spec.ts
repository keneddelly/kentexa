import { ForbiddenException } from '@nestjs/common';
import { GrowthService, growthApproverIds } from './growth.service';

describe('growth approvers and sending', () => {
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as any;

  afterEach(() => { delete process.env.GROWTH_APPROVER_USER_IDS; jest.clearAllMocks(); });

  it('has no approvers unless the owner lists user ids', () => {
    expect(growthApproverIds().size).toBe(0);
    process.env.GROWTH_APPROVER_USER_IDS = '7, 9,x,-2';
    expect([...growthApproverIds()].sort()).toEqual([7, 9]);
  });

  it('refuses approval from anyone not listed', async () => {
    const db = { query: jest.fn() } as any;
    const svc = new GrowthService(db, audit);
    await expect(svc.approveDraft(1, 42)).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('refuses a hand-sent record when no approval exists', async () => {
    const db = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 5, leadId: 3, recipient: 'https://x.tz/a', platform: 'instagram', action: 'comment', contentHash: 'h', status: 'pending_approval' }])
      .mockResolvedValueOnce([]) } as any;
    const svc = new GrowthService(db, audit);
    await expect(svc.markSentByHand(5, 1)).rejects.toThrow('approval_no_approval');
    expect(db.query).toHaveBeenCalledTimes(2);
  });
});
