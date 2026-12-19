/**
 * Lightweight social conversation for Ester.
 *
 * These replies cover ordinary greetings and acknowledgements before product
 * discovery or support intent classification. Match only short standalone
 * messages so a greeting inside a real question does not swallow the question.
 */
const normalise = (value: string): string => value
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\\u0300-\\u036f]/g, '')
  .replace(/[^a-z0-9!?' ]+/g, ' ')
  .replace(/\\s+/g, ' ')
  .trim()
  .replace(/[!?]+$/g, '')
  .trim();

const SWAHILI: Record<string, string> = {
  mambo: 'Mambo! Habari yako leo?',
  'mambo vipi': 'Poa kabisa! Wewe mambo yako vipi?',
  vipi: 'Poa! Unaendeleaje?',
  'niaje': 'Fresh kabisa! Wewe uko aje?',
  'uko aje': 'Niko vizuri, asante. Wewe uko aje?',
  'habari': 'Nzuri kabisa, asante! Habari zako?',
  'habari yako': 'Nzuri kabisa, asante! Wewe unaendeleaje?',
  'habari za leo': 'Nzuri kabisa! Siku yako inaendeleaje?',
  hujambo: 'Sijambo, asante! Wewe hujambo?',
  hamjambo: 'Hatujambo, asante! Karibuni.',
  salama: 'Salama kabisa! Na wewe je?',
  poa: 'Poa sana! Kuna jambo ungependa tuzungumzie?',
  fresh: 'Fresh kabisa! Nipo hapa.',
  sawa: 'Sawa kabisa.',
  'sawa sawa': 'Sawa kabisa. Tuko pamoja.',
  asante: 'Karibu sana! Nimefurahi kusaidia.',
  'asante sana': 'Karibu sana! Wakati wowote.',
  shukrani: 'Karibu! Asante na wewe.',
  'upo': 'Nipo hapa! Tuongee, unahitaji nini?',
  'upo hapo': 'Nipo kabisa. Nakusikiliza.',
  'uko hapo': 'Ndiyo, nipo hapa. Tuendelee.',
  'za kwako': 'Nzuri kabisa, asante! Za kwako?',
  'usiku mwema': 'Usiku mwema na wewe. Pumzika vizuri!',
  'habari za asubuhi': 'Habari za asubuhi! Natumaini umeamka salama.',
  'habari za jioni': 'Habari za jioni! Siku yako imekuwaje?',
};

const ENGLISH: Record<string, string> = {
  hi: 'Hi! How are you doing today?',
  hey: 'Hey! Good to hear from you. How can I help?',
  hello: 'Hello! How is your day going?',
  'good morning': 'Good morning! I hope your day is off to a good start.',
  'good afternoon': 'Good afternoon! How is your day going?',
  'good evening': 'Good evening! How has your day been?',
  'how are you': "I'm doing well, thank you! How are you?",
  'how are you doing': "I'm doing well, thanks for asking. How are you?",
  thanks: "You're very welcome! Happy to help.",
  'thank you': "You're very welcome! Anytime.",
  'thank you so much': "You're very welcome. I'm glad I could help.",
  okay: 'Okay! Sounds good.',
  ok: 'Okay! Sounds good.',
  'all right': 'Alright. I'm here whenever you need me.',
  'are you there': "Yes, I'm here. What would you like to talk about?",
  'you there': "I'm here! Go ahead, I'm listening.",
};

export function answerEsterSmallTalk(message: string): string | null {
  const q = normalise(message);
  if (!q || q.length > 48 || q.split(' ').length > 5) return null;
  return SWAHILI[q] ?? ENGLISH[q] ?? null;
}
