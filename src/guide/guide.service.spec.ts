import { GuideService } from './guide.service';

describe('GuideService semantic intent priority', () => {
  it('uses semantic understanding for a natural request not covered by exact phrases', async () => {
    const transactionManager = { query: jest.fn().mockResolvedValue([]) };
    const db = {
      query: jest.fn().mockResolvedValue([]),
      transaction: jest.fn((work: (manager: typeof transactionManager) => Promise<unknown>) => work(transactionManager)),
    };
    const discovery = { discover: jest.fn().mockResolvedValue(null) };
    const intent = { classify: jest.fn().mockResolvedValue('create_post') };
    const service = new GuideService(db as any, discovery as any, intent as any);

    // The member describes the goal conversationally rather than saying "create a post".
    const answer = await service.ask(42, 'I want to tell people what happened today');

    expect(intent.classify).toHaveBeenCalledWith('I want to tell people what happened today', 42);
    expect(answer.answered).toBe(true);
    expect(answer.text).toContain('To publish a post');
    expect(answer.featureKeys).toContain('create_post');
  });

  it('keeps deterministic phrase matching when semantic classification is unavailable', async () => {
    const transactionManager = { query: jest.fn().mockResolvedValue([]) };
    const db = {
      query: jest.fn().mockResolvedValue([]),
      transaction: jest.fn((work: (manager: typeof transactionManager) => Promise<unknown>) => work(transactionManager)),
    };
    const discovery = { discover: jest.fn().mockResolvedValue(null) };
    const intent = { classify: jest.fn().mockResolvedValue(null) };
    const service = new GuideService(db as any, discovery as any, intent as any);

    const answer = await service.ask(42, 'like a post');

    expect(answer.answered).toBe(true);
    expect(answer.featureKeys).toContain('social_engagement');
  });
});
