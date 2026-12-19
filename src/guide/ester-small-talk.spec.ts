import { answerEsterSmallTalk } from './ester-small-talk';

describe('Ester everyday conversation', () => {
  it.each([
    ['Mambo', 'Mambo! Habari yako leo?'],
    ['Hujambo?', 'Sijambo, asante! Wewe hujambo?'],
    ['Habari za leo', 'Nzuri kabisa! Siku yako inaendeleaje?'],
    ['sawa', 'Sawa kabisa.'],
    ['Asante sana', 'Karibu sana! Wakati wowote.'],
    ['Upo hapo?', 'Nipo kabisa. Nakusikiliza.'],
    ['Good morning', 'Good morning! I hope your day is off to a good start.'],
    ['Thank you', "You're very welcome! Anytime."],
  ])('responds naturally to "%s"', (message, expected) => {
    expect(answerEsterSmallTalk(message)).toBe(expected);
  });

  it('does not swallow a real question that contains a greeting', () => {
    expect(answerEsterSmallTalk('Mambo, nawezaje kujiunga na Jumuiya?')).toBeNull();
  });

  it('does not treat a longer question as small talk', () => {
    expect(answerEsterSmallTalk('Asante, naomba unieleze jinsi ya kutumia Moments')).toBeNull();
  });
});
