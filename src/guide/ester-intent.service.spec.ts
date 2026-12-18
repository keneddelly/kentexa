import { EsterIntentService } from './ester-intent.service';

describe('EsterIntentService', () => {
  const prompts = {
    guideIntentPrompt: jest.fn(() => ({
      system: 'Classify into one reviewed intent.',
      schema: { type: 'object' },
      schemaName: 'ester_intent_classification',
    })),
  };

  it('maps varied wording to an allowed reviewed intent at high confidence', async () => {
    const ai = {
      generate: jest.fn().mockResolvedValue({
        data: { intentKey: 'create_post', confidence: 'high' },
      }),
    };
    const service = new EsterIntentService(ai as any, prompts as any);

    await expect(service.classify('I want to tell people what happened today', 42))
      .resolves.toBe('create_post');
    expect(ai.generate).toHaveBeenCalledWith(expect.objectContaining({
      task: 'guide-intent',
      userId: 42,
      temperature: 0,
      schemaName: 'ester_intent_classification',
    }));
  });

  it('does not guess when the classifier confidence is not high', async () => {
    const ai = {
      generate: jest.fn().mockResolvedValue({
        data: { intentKey: 'create_post', confidence: 'medium' },
      }),
    };
    const service = new EsterIntentService(ai as any, prompts as any);
    await expect(service.classify('something unclear')).resolves.toBeNull();
  });

  it('rejects intent keys that are not in the reviewed catalogue', async () => {
    const ai = {
      generate: jest.fn().mockResolvedValue({
        data: { intentKey: 'invented_admin_action', confidence: 'high' },
      }),
    };
    const service = new EsterIntentService(ai as any, prompts as any);
    await expect(service.classify('please do something')).resolves.toBeNull();
  });
});
