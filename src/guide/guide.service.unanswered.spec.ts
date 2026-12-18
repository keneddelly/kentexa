import { GuideService } from './guide.service';

// Unanswered questions must be stored with why they were not answered, so they can be reviewed.
// These tests check the saved metadata; the customer-facing answer is covered elsewhere.

const UNKNOWN = 'zzqx blorf wibble plonk';

function build(opts: { discover?: any; classify?: any }) {
  const saved: any[] = [];
  const manager = {
    query: jest.fn(async (sql: string, params: any[]) => {
      if (sql.includes("'ester'")) saved.push(params);
      return [];
    }),
  };
  const db: any = {
    query: jest.fn(async () => []),
    transaction: async (cb: any) => cb(manager),
  };
  const discovery: any = { discover: jest.fn(opts.discover ?? (async () => null)) };
  const intent: any = { classify: jest.fn(opts.classify ?? (async () => null)) };
  return { service: new GuideService(db, discovery, intent), saved };
}

const metadataOf = (saved: any[]) => JSON.parse(saved[0][7]);

test('a question with no lesson match is saved with reason no_lesson_match and no intent', async () => {
  const { service, saved } = build({});
  const answer = await service.ask(7, UNKNOWN);
  expect(answer.answered).toBe(false);
  const meta = metadataOf(saved);
  expect(meta.unanswered).toEqual(expect.objectContaining({ reason: 'no_lesson_match', intentKey: null }));
  expect(typeof meta.unanswered.language).toBe('string');
});

test('a classifier failure is saved as classifier_unavailable, not as a plain no-match', async () => {
  const { service, saved } = build({ classify: async () => { throw new Error('ai down'); } });
  await service.ask(7, UNKNOWN);
  expect(metadataOf(saved).unanswered.reason).toBe('classifier_unavailable');
});

test('an empty discovery search is saved as discovery_no_match', async () => {
  const { service, saved } = build({
    discover: async () => ({ text: 'Hakuna bidhaa', answered: false, featureKeys: [] }),
  });
  await service.ask(7, 'nataka kinasa sauti');
  expect(metadataOf(saved).unanswered.reason).toBe('discovery_no_match');
});

test('an answered question stores no unanswered record', async () => {
  const { service, saved } = build({
    discover: async () => ({ text: 'Ndiyo', answered: true, featureKeys: ['x'] }),
  });
  await service.ask(7, 'nataka kinasa sauti');
  expect(metadataOf(saved).unanswered).toBeUndefined();
});
