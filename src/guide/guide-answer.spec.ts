import { KB_APPROVED_FEATURES, KB_FEATURES, KB_VERSION } from '../growth/knowledge/kentexa-features';
import { answerFromKnowledge, FALLBACK_SW } from './guide-answer';

const FEATURES = [
  { key: 'pos', title: 'POS', summary: '', approvalStatus: 'approved' as const, approvedClaims: ['POS inakusaidia kurekodi mauzo.'] },
  { key: 'resale', title: 'Uza tena', summary: '', approvalStatus: 'needs_review' as const, approvedClaims: ['Claim ambayo bado haijaidhinishwa.'] },
];

describe('Kentexa Guide answers', () => {
  it('gives the honest fallback while knowledge base version 0 is unapproved', () => {
    const r = answerFromKnowledge('POS ni nini?', FEATURES, 0);
    expect(r).toEqual({ answered: false, text: FALLBACK_SW, featureKeys: [] });
  });

  it('answers only from explicitly approved claims', () => {
    const r = answerFromKnowledge('Naomba habari ya POS', FEATURES, 1);
    expect(r.answered).toBe(true);
    expect(r.text).toBe('POS inakusaidia kurekodi mauzo.');
    expect(r.featureKeys).toEqual(['pos']);
    expect(r.actionLabel).toBe('Angalia biashara zangu');
    expect(r.actionPage).toBe('MyBusinesses');
  });

  it('never uses claims from a feature marked for review, even if claims are present', () => {
    const r = answerFromKnowledge('uza tena ni nini', FEATURES, 1);
    expect(r).toEqual({ answered: false, text: FALLBACK_SW, featureKeys: [] });
  });

  it('keeps the catalogue approval state explicit and consistent', () => {
    expect(KB_VERSION).toBe(2);
    expect(KB_FEATURES.filter((feature) => feature.approvalStatus === 'approved')).toHaveLength(8);
    expect(KB_FEATURES.filter((feature) => feature.approvalStatus === 'needs_review')).toHaveLength(4);
    expect(KB_APPROVED_FEATURES.every((feature) => feature.approvalStatus === 'approved' && feature.approvedClaims.length > 0)).toBe(true);
  });

  it('falls back when nothing in the question matches', () => {
    expect(answerFromKnowledge('hali ya hewa leo').answered).toBe(false);
  });
});
