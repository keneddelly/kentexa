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
});
