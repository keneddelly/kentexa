import { answerFromCommonQuestionResources, answerFromCommonQuestionIntent, getCommonQuestionIntents } from './ester-common-questions';

describe('Ester common customer questions', () => {
  it('answers seller-contact questions with the verified product-page action', () => {
    const answer = answerFromCommonQuestionResources('Nataka kumuuliza muuzaji kuhusu bidhaa');
    expect(answer?.answered).toBe(true);
    expect(answer?.text).toContain('Tuma ujumbe');
  });

  it('answers product-review questions in English', () => {
    const answer = answerFromCommonQuestionResources('How can I rate a product?');
    expect(answer?.answered).toBe(true);
    expect(answer?.text).toContain('Go to **Reviews**');
  });

  it('explains that one-off classified ads do not require seller-role onboarding', () => {
    const answer = answerFromCommonQuestionIntent('I only want to sell one used item', 'create_classified_listing');
    expect(answer?.answered).toBe(true);
    expect(answer?.text).toContain('does not require you to first apply for the Seller role');
    expect(answer?.actionPage).toBe('ClassifiedsPublic');
  });

  it('explains the actual classified search fields', () => {
    const answer = answerFromCommonQuestionIntent('How do I find an advert?', 'search_classified_listings');
    expect(answer?.text).toContain('title, description, location, and category');
  });

  it('exposes varied natural-language examples for semantic classification', () => {
    const candidates = getCommonQuestionIntents();
    expect(candidates.find((item) => item.key === 'buyer_message_seller')?.examples.length).toBeGreaterThan(5);
    expect(candidates.find((item) => item.key === 'create_classified_listing')?.examples).toContain('I want to sell my phone');
  });
});
