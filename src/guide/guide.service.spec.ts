import { GuideService } from './guide.service';

describe('GuideService semantic intent priority', () => {
  it('uses the understood goal before an overlapping keyword lesson', async () => {
    const transactionManager = { query: jest.fn().mockResolvedValue([]) };
    const db = {
      query: jest.fn().mockResolvedValue([]),
      transaction: jest.fn((work: (manager: typeof transactionManager) => Promise<unknown>) => work(transactionManager)),
    };
    const discovery = { discover: jest.fn().mockResolvedValue(null) };
    const intent = { classify: jest.fn().mockResolvedValue('create_post') };
    const service = new GuideService(db as any, discovery as any, intent as any);

    // "share a post" overlaps the social-engagement vocabulary, but the
    // classifier identifies that the member wants to publish a new post.
    const answer = await service.ask(42, 'How do I share a post with my followers?');

    expect(intent.classify).toHaveBeenCalledWith('How do I share a post with my followers?', 42);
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
