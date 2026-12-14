import { insertMention, mentionBeingTyped, mentionsForPayload, mentionsFromReferences, MAX_MENTIONS, shiftMentions } from './mentions';

describe('@mentions in the composer', () => {
  test('an @ being typed is found at the caret, with its query', () => {
    expect(mentionBeingTyped('habari @Duka', 12)).toEqual({ start: 7, query: 'Duka' });
    expect(mentionBeingTyped('barua@mtu', 9)).toBeNull(); // an email address is not a mention
    expect(mentionBeingTyped('hakuna', 6)).toBeNull();
  });

  test('picking inserts the name, blue on the post, and records where it sits', () => {
    const typed = { start: 7, query: 'Du' };
    const r = insertMention('habari @Du', typed, { kind: 'series', entityId: 4, title: 'Duka la Juma' }, 10);
    expect(r.text).toBe('habari @Duka la Juma ');
    expect(r.mention).toEqual({ kind: 'series', entityId: 4, startOffset: 7, endOffset: 20, matchedText: '@Duka la Juma' });
    expect(r.text.slice(r.mention.startOffset, r.mention.endOffset)).toBe(r.mention.matchedText);
  });

  test('a mention moves when text is typed before it, and is dropped when the writer edits it', () => {
    const mention = { kind: 'product', entityId: 9, startOffset: 6, endOffset: 12, matchedText: '@Simu' };
    const before = 'Hi @Simu ya';
    expect(shiftMentions(before, 'Hi kwa rafiki @Simu ya', [mention])).toEqual([{ ...mention, startOffset: 15, endOffset: 21 }]);
    expect(shiftMentions(before, 'Hi @Simi ya', [mention])).toEqual([]);
  });

  test('a saved post keeps its mentions, and only the checked parts are sent', () => {
    const refs = [
      { entityType: 'user', entityId: 77, profileId: 12, source: 'mention', matchedText: '@Juma', startOffset: 0, endOffset: 5 },
      { entityType: 'business', entityId: 3, source: 'automatic', matchedText: 'Duka', startOffset: 9, endOffset: 13 },
    ];
    const mine = mentionsFromReferences(refs);
    expect(mine).toEqual([{ kind: 'profile', entityId: 12, startOffset: 0, endOffset: 5, matchedText: '@Juma' }]);
    expect(mentionsForPayload(mine)[0]).toEqual({ kind: 'profile', entityId: 12, startOffset: 0, endOffset: 5, matchedText: '@Juma' });
    expect(MAX_MENTIONS).toBe(10);
  });
});
