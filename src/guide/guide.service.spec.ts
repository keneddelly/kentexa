import { GuideService } from './guide.service';

describe('GuideService conversation integrity', () => {
  const db: any = {
    query: jest.fn(),
    transaction: jest.fn(),
  };
  const discovery: any = { discover: jest.fn() };
  const intent: any = { classify: jest.fn() };
  const ai: any = { generate: jest.fn() };
  const prompts: any = {
    esterOrchestrationPrompt: jest.fn(() => ({ system: 'plan', schema: {}, schemaName: 'plan' })),
    esterResponsePrompt: jest.fn(() => ({ system: 'answer', schema: {}, schemaName: 'answer' })),
  };
  let service: GuideService;

  beforeEach(() => {
    jest.clearAllMocks();
    db.query.mockResolvedValue([]);
    db.transaction.mockImplementation(async (work: (manager: any) => Promise<unknown>) =>
      work({ query: jest.fn().mockResolvedValue([]) }));
    discovery.discover.mockResolvedValue(null);
    intent.classify.mockResolvedValue(null);
    ai.generate.mockRejectedValue(new Error('AI unavailable'));
    service = new GuideService(db, discovery, intent, ai, prompts);
  });

  it('persists the user message before calling an external AI provider', async () => {
    await service.ask(77, 'Nisaidie kutumia Kentexa');

    expect(db.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("INSERT INTO public.ester_guide_message (user_id, sender, content"),
      [77, 'Nisaidie kutumia Kentexa'],
    );
    expect(db.query.mock.invocationCallOrder[1]).toBeLessThan(ai.generate.mock.invocationCallOrder[0]);
    expect(db.transaction).toHaveBeenCalledTimes(1);
  });

  it('clears only the authenticated user conversation', async () => {
    await service.clearThread(77);

    expect(db.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('DELETE FROM public.ester_guide_message WHERE user_id = $1'),
      [77],
    );
  });
});
