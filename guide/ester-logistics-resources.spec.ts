import {
  answerFromLogisticsResourceIntent,
  answerFromLogisticsResources,
  getLogisticsResourceIntents,
} from './ester-logistics-resources';

describe('Ester verified logistics lessons', () => {
  it.each([
    ['Nataka kutuma mzigo', 'sender_create_parcel', 'Tuma Mzigo'],
    ['How do I send a parcel?', 'sender_create_parcel', 'Send a Parcel'],
    ['Comment envoyer un colis', 'sender_create_parcel', 'Envoyer un colis'],
    ['Nawezaje kuombewa wakala achukue mzigo?', 'sender_request_pickup', 'code'],
    ['Track my parcel', 'receiver_track_parcel', 'waybill number'],
    ['Nachukuaje mzigo ofisini?', 'receiver_collect_parcel', 'tarakimu 6'],
    ['How do I work as a delivery agent?', 'agent_workflow', 'six-digit sender code'],
    ['Ofisi ya Kentexa inafanyaje kazi?', 'office_workflow', 'Super Agent'],
    ['I own a bus and want to transport parcels', 'carrier_workflow', 'per kilogram'],
  ])('answers %s from the reviewed lesson', (question, key, expected) => {
    const answer = answerFromLogisticsResources(question);
    expect(answer?.answered).toBe(true);
    expect(answer?.featureKeys).toContain(key);
    expect(answer?.text.toLowerCase()).toContain(expected.toLowerCase());
  });

  it('classifies paraphrases only into known logistics lessons', () => {
    const candidates = getLogisticsResourceIntents();
    expect(candidates.map((item) => item.key)).toEqual(expect.arrayContaining([
      'sender_create_parcel',
      'sender_request_pickup',
      'receiver_track_parcel',
      'receiver_collect_parcel',
      'agent_workflow',
      'office_workflow',
      'carrier_workflow',
    ]));
    const answer = answerFromLogisticsResourceIntent('Je veux récupérer mon colis au bureau', 'receiver_collect_parcel');
    expect(answer?.answered).toBe(true);
    expect(answer?.text).toContain('code à six chiffres');
  });

  it('does not guess when a question is outside the logistics lessons', () => {
    expect(answerFromLogisticsResources('What is the weather today?')).toBeNull();
  });

  it('never claims to see a user parcel status from the chat', () => {
    const answer = answerFromLogisticsResources('Where is my package?');
    expect(answer?.text).toContain('cannot see your parcel’s live status');
  });
});
