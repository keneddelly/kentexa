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
      3,
      expect.stringContaining("INSERT INTO public.ester_guide_message (user_id, sender, content"),
      [77, 'Nisaidie kutumia Kentexa'],
    );
    expect(db.query.mock.invocationCallOrder[2]).toBeLessThan(ai.generate.mock.invocationCallOrder[0]);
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
  it('does not let generated AI text rewrite an approved knowledge answer', async () => {
    ai.generate.mockResolvedValueOnce({ data: {
      intent: 'support', shouldSearch: false, searchQuery: '', confidence: 'high',
    } });

    const answer = await service.ask(77, 'POS ni nini?');

    expect(answer.answered).toBe(true);
    expect(answer.featureKeys).toContain('pos');
    expect(answer.text).toContain('POS');
    expect(ai.generate).toHaveBeenCalledTimes(1);
  });

  it('starts a guided lesson with only the first actionable step', async () => {
    intent.classify.mockResolvedValue('place_product_order');

    const answer = await service.ask(77, 'How do I order a product on Kentexa?');

    expect(answer.text).toContain('Step 1 of');
    expect(answer.text).not.toContain('Step 2 of');
    expect(answer.text).toContain('say “done”');
    expect(ai.generate).not.toHaveBeenCalled();
  });

  it('does not advance a guided lesson when the user only says thanks', async () => {
    db.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT metadata FROM public.ester_guide_message')) {
        return [{ metadata: { guidedLesson: { key: 'place_product_order', steps: ['Open Search.', 'Open the product.'], index: 0, intro: 'Let us order a product.' } } }];
      }
      return [];
    });

    const answer = await service.ask(77, 'Asante');

    expect(answer.text).toBe('Karibu sana!');
    expect(ai.generate).toHaveBeenCalledTimes(1);
  });

  it('keeps a guided lesson active when the user asks how to complete the current step', async () => {
    db.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT metadata FROM public.ester_guide_message')) {
        return [{ metadata: { guidedLesson: { key: 'place_product_order', steps: ['Open Search.', 'Open the product.'], index: 0, intro: 'Let us order a product.' } } }];
      }
      return [];
    });

    const answer = await service.ask(77, 'How do I open Search?');

    expect(answer.text).toContain('Step 1 of 2');
    expect(answer.text).toContain('Open Search.');
    expect(answer.text).not.toContain('Step 2 of 2');
    expect(ai.generate).not.toHaveBeenCalled();
  });

  it('recognizes short payment-verification requests as guided lessons in English', async () => {
    intent.classify.mockResolvedValue('payment_guidance');

    const answer = await service.ask(77, 'Receipt and order-status verification.');

    expect(intent.classify).toHaveBeenCalledWith('Receipt and order-status verification.', 77);
    expect(answer.text).toContain('Step 1 of');
    expect(answer.text).not.toContain('Step 2 of');
    expect(answer.text).toContain('say “done”');
    expect(ai.generate).not.toHaveBeenCalled();
  });

  it('detects ordinary French discovery wording consistently with discovery cards', async () => {
    ai.generate
      .mockResolvedValueOnce({ data: {
        intent: 'product', shouldSearch: true, searchQuery: 'caméra', confidence: 'high',
      } })
      .mockResolvedValueOnce({ data: { text: 'Voici les résultats.' } });
    discovery.discover.mockResolvedValue({
      answered: true, text: 'J’ai trouvé des résultats.', featureKeys: ['live_discovery'],
      recommendations: [{ id: 12, type: 'product', title: 'Caméra de sécurité' }],
    });

    const answer = await service.ask(77, 'Je cherche une caméra pour la maison');

    expect(answer.text).toBe('Voici les résultats.');
    expect(JSON.parse(ai.generate.mock.calls[1][0].prompt).targetLanguage).toBe('French');
  });

  it('passes the detected language and brevity request to Ester response generation', async () => {
    ai.generate
      .mockResolvedValueOnce({ data: {
        intent: 'support', shouldSearch: false, searchQuery: '', confidence: 'high',
      } })
      .mockResolvedValueOnce({ data: { text: 'Start by setting up your business profile.' } });

    const answer = await service.ask(77, 'Explain to me shortly. How to start business in Kentexa?');

    expect(answer.text).toBe('Start by setting up your business profile.');
    const responseInput = JSON.parse(ai.generate.mock.calls[1][0].prompt);
    expect(responseInput.targetLanguage).toBe('English');
    expect(responseInput.responseStyle).toContain('Very brief');
    expect(responseInput.accountContextInstruction).toContain('customer-facing labels');
  });

  it('forces Series intent when the planner mistakes an AI Series request for a product search', async () => {
    ai.generate
      .mockResolvedValueOnce({ data: { intent: 'product', shouldSearch: true, searchQuery: 'AI', confidence: 'high' } })
      .mockResolvedValueOnce({ data: { text: 'I found an AI Series.' } });
    discovery.discover.mockResolvedValue({
      answered: true, text: 'I found an AI Series.', featureKeys: ['live_discovery'],
      recommendations: [{ id: 12, type: 'series', title: 'AI and the Future' }],
    });

    const answer = await service.ask(77, 'Find me an AI series');

    expect(discovery.discover).toHaveBeenCalledWith('Find me an AI series', 77, true, 'content');
    expect(answer.text).toBe('I found an AI Series.');
  });

  it('forces direct Lipa Namba questions into the verified one-step payment lesson', async () => {
    intent.classify.mockResolvedValue(null);

    const answer = await service.ask(77, 'how to pay with lipa number');

    expect(answer.text).toContain('Step 1 of');
    expect(answer.text).toContain('My Orders');
    expect(answer.text).not.toContain('Step 2 of');
    expect(ai.generate).not.toHaveBeenCalled();
  });

  it('starts guided payment help from short instruction and verification phrases', async () => {
    intent.classify.mockResolvedValue('payment_guidance');

    const answer = await service.ask(77, 'Receipt and order-status verification.');

    expect(intent.classify).toHaveBeenCalledWith('Receipt and order-status verification.', 77);
    expect(answer.text).toContain('Step 1 of');
    expect(answer.text).not.toContain('Step 2 of');
  });


  it.each([
    'Nani mwanzilishi wa Kentexa?',
    'Kentexa ilianzishwa na nani?',
    'Who founded Kentexa?',
  ])('answers verified founder questions without claiming legal ownership: %s', async (question) => {
    const answer = await service.ask(77, question);
    expect(answer.answered).toBe(true);
    expect(answer.featureKeys).toContain('kentexa_founder');
    expect(answer.text).toContain('Kened Dezdery Francis');
    expect(answer.text).not.toContain('University of Dar es Salaam');
  });

  it('describes Kentexa purpose without presenting it as official mission wording', async () => {
    const answer = await service.ask(77, 'What is the purpose of Kentexa?');
    expect(answer.answered).toBe(true);
    expect(answer.featureKeys).toContain('kentexa_purpose');
    expect(answer.text).toContain('not a quotation');
  });

});