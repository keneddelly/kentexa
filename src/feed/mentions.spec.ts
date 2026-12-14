import { cleanMentionInputs, mergeInlineReferences, MAX_MENTIONS } from './mentions';

describe('@mentions (owner approved 2026-12-14)', () => {
  const good = { kind: 'series', entityId: 7, startOffset: 4, endOffset: 12, matchedText: '@Kiswahili' };

  it('keeps well-formed mentions and drops the rest silently', () => {
    expect(cleanMentionInputs([good])).toEqual([good]);
    expect(cleanMentionInputs([{ ...good, kind: 'unknown' }])).toEqual([]);
    expect(cleanMentionInputs([{ ...good, entityId: 0 }])).toEqual([]);
    expect(cleanMentionInputs([{ ...good, endOffset: 4 }])).toEqual([]);
    expect(cleanMentionInputs([{ ...good, matchedText: 'Kiswahili' }])).toEqual([]);
    expect(cleanMentionInputs('x')).toEqual([]);
  });

  it('caps the number of mentions per post', () => {
    const many = Array.from({ length: MAX_MENTIONS + 5 }, (_, i) => ({ ...good, entityId: i + 1, startOffset: i * 20, endOffset: i * 20 + 8 }));
    expect(cleanMentionInputs(many)).toHaveLength(MAX_MENTIONS);
  });

  it('an explicit mention wins over an automatic name where they overlap', () => {
    const explicit = [{ entityType: 'series', entityId: 7, startOffset: 4, endOffset: 12, matchedText: '@Kiswahili', source: 'mention' }];
    const automatic = [
      { entityType: 'product', entityId: 3, startOffset: 5, endOffset: 9, matchedText: 'Kisw', source: 'automatic' },
      { entityType: 'business', entityId: 9, startOffset: 30, endOffset: 36, matchedText: 'Duka', source: 'automatic' },
    ];
    const merged = mergeInlineReferences(explicit, automatic);
    expect(merged.map((r) => r.entityType)).toEqual(['series', 'business']);
  });
});
