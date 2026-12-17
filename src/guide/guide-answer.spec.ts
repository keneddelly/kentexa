import { answerFromKnowledge, FALLBACK_SW } from './guide-answer';

const FEATURES = [
  { key: 'pos', title: 'POS', summary: '', approvedClaims: ['POS inakusaidia kurekodi mauzo.'] },
  { key: 'resale', title: 'Uza tena', summary: '', approvedClaims: [] },
];

describe('Kentexa Guide answers', () => {
  it('gives the honest fallback while knowledge base version 0 is unapproved', () => {
    const r = answerFromKnowledge('POS ni nini?', FEATURES, 0);
    expect(r).toEqual({ answered: false, text: FALLBACK_SW, featureKeys: [] });
  });

  it('answers only from approved claims', () => {
    const r = answerFromKnowledge('Naomba habari ya POS', FEATURES, 1);
    expect(r.answered).toBe(true);
    expect(r.text).toBe('POS inakusaidia kurekodi mauzo.');
    expect(r.featureKeys).toEqual(['pos']);
    expect(r.actionLabel).toBe('Angalia biashara zangu');
    expect(r.actionPage).toBe('MyBusinesses');
  });

  it('never mentions a feature that has no approved claim', () => {
    const r = answerFromKnowledge('uza tena ni nini', FEATURES, 1);
    expect(r.answered).toBe(false);
    expect(r.text).toBe(FALLBACK_SW);
  });

  it('falls back when nothing in the question matches', () => {
    expect(answerFromKnowledge('hali ya hewa leo', FEATURES, 1).answered).toBe(false);
  });
});
