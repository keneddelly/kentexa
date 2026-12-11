import { pickSuggestion, Summary, TOPIC_THRESHOLD } from './suggestion-rules';

const base = (over: Partial<Summary> = {}): Summary => ({
  topics: [], topicLabels: { crypto: 'Crypto' }, communities: [], seriesTopics: [], postsWithPhoto: 1, postsTotal: 1, ...over,
});

describe('pickSuggestion', () => {
  it('suggests creating a community after the threshold on a topic with no community', () => {
    const s = pickSuggestion(base({ topics: [{ topic: 'crypto', posts: TOPIC_THRESHOLD }] }), new Set());
    expect(s?.ruleKey).toBe('topic_community');
    expect(s?.action.page).toBe('CreateCommunity');
    expect(s?.action.params).toEqual({ topicKey: 'crypto' });
    expect(s?.title).toContain('Crypto');
  });

  it('suggests joining when a community already exists for the topic', () => {
    const s = pickSuggestion(base({
      topics: [{ topic: 'crypto', posts: 5 }],
      communities: [{ id: 9, name: 'Crypto TZ', topicKey: 'crypto' }],
    }), new Set());
    expect(s?.action.page).toBe('Community-9');
  });

  it('does not suggest below the threshold', () => {
    expect(pickSuggestion(base({ topics: [{ topic: 'crypto', posts: TOPIC_THRESHOLD - 1 }], postsWithPhoto: 1 }), new Set())).toBeNull();
  });

  it('skips dismissed suggestions', () => {
    const s = pickSuggestion(base({ topics: [{ topic: 'crypto', posts: 4 }] }), new Set(['topic_community:crypto']));
    expect(s).toBeNull();
  });

  it('suggests a photo when no post has one', () => {
    const s = pickSuggestion(base({ postsWithPhoto: 0, postsTotal: 2 }), new Set());
    expect(s?.ruleKey).toBe('first_photo');
  });

  it('returns nothing for a new account', () => {
    expect(pickSuggestion(base({ postsTotal: 0, postsWithPhoto: 0 }), new Set())).toBeNull();
  });

  it('suggests a series after the threshold when no series covers the topic', () => {
    const s = pickSuggestion(base({
      topics: [{ topic: 'crypto', posts: TOPIC_THRESHOLD }],
      communities: [{ id: 9, name: 'Crypto TZ', topicKey: 'crypto' }],
    }), new Set(['topic_community:crypto']));
    expect(s?.ruleKey).toBe('series_from_topic');
    expect(s?.action.page).toBe('MySeries');
  });

  it('does not suggest a series when one already covers the topic', () => {
    const s = pickSuggestion(base({
      topics: [{ topic: 'crypto', posts: 5 }],
      communities: [{ id: 9, name: 'Crypto TZ', topicKey: 'crypto' }],
      seriesTopics: ['crypto'],
    }), new Set(['topic_community:crypto']));
    expect(s).toBeNull();
  });

  it('asks a store with products to add its WhatsApp and location', () => {
    const s = pickSuggestion(base({ commerce: { products: 2, services: 0, hasStoreWhatsApp: false, hasStoreLocation: true } }), new Set());
    expect(s?.ruleKey).toBe('store_profile');
    expect(s?.action.page).toBe('StoreSettings');
  });

  it('does not ask a person with no products or services about the store', () => {
    const s = pickSuggestion(base({ commerce: { products: 0, services: 0, hasStoreWhatsApp: false, hasStoreLocation: false } }), new Set());
    expect(s).toBeNull();
  });

  it('points at the product that needs a price or photo, and skips dismissed ones', () => {
    const summary = base({
      commerce: { products: 2, services: 0, hasStoreWhatsApp: true, hasStoreLocation: true },
      productsNeedingDetails: [{ id: 5, name: 'Kamera', noPrice: true, noPhoto: false }, { id: 6, name: 'Simu', noPrice: false, noPhoto: true }],
    });
    expect(pickSuggestion(summary, new Set())?.action.page).toBe('EditProduct-5');
    expect(pickSuggestion(summary, new Set(['product_details:product-5']))?.action.page).toBe('EditProduct-6');
  });

  it('warns about low stock', () => {
    const s = pickSuggestion(base({ lowStock: [{ id: 7, name: 'Betri', stock: 1 }] }), new Set());
    expect(s?.ruleKey).toBe('low_stock');
    expect(s?.title).toContain('Betri');
  });

  it('asks for a price on a service without one', () => {
    const s = pickSuggestion(base({ servicesNeedingPrice: [{ id: 3, title: 'Fundi wa umeme' }] }), new Set());
    expect(s?.ruleKey).toBe('service_price');
    expect(s?.action.page).toBe('MyServices');
  });

  it('asks the seller to reply to a customer who has waited too long', () => {
    const s = pickSuggestion(base({ unanswered: [{ conversationId: 12 }] }), new Set());
    expect(s?.ruleKey).toBe('unanswered_customer');
    expect(s?.scopeId).toBe('conversation-12');
    expect(s?.action.page).toBe('SellerInbox');
  });

  it('skips a dismissed conversation and moves to the next', () => {
    const summary = base({ unanswered: [{ conversationId: 12 }, { conversationId: 13 }] });
    expect(pickSuggestion(summary, new Set(['unanswered_customer:conversation-12']))?.scopeId).toBe('conversation-13');
  });
});
