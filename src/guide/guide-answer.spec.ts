import { KB_APPROVED_FEATURES, KB_FEATURES, KB_VERSION } from '../growth/knowledge/kentexa-features';
import { answerFromKnowledge, answerFromKnowledgeIntent, getGuideIntentCandidates, FALLBACK_SW } from './guide-answer';

const FEATURES = [
  { key: 'pos', title: 'POS', summary: '', approvalStatus: 'approved' as const, approvedClaims: ['POS inakusaidia kurekodi mauzo.'] },
  { key: 'resale', title: 'Uza tena', summary: '', approvalStatus: 'needs_review' as const, approvedClaims: ['Claim ambayo bado haijaidhinishwa.'] },
];

describe('Kentexa Guide customer-care answers', () => {

  it.each([
    ['Mambo', 'Mambo! Karibu Kentexa.'],
    ['Habari', 'Mambo! Karibu Kentexa.'],
    ['Asante', 'Karibu sana!'],
    ['Sawa', 'Sawa kabisa!'],
    ['Poa', 'Sawa kabisa!'],
    ['Hello Ester', 'Hello! Welcome to Kentexa.'],
    ['Thank you', "You're welcome!"],
    ['Okay', 'Great!'],
  ])('responds naturally to small talk: %s', (question, expected) => {
    const r = answerFromKnowledge(question);
    expect(r.answered).toBe(true);
    expect(r.featureKeys).toContain('small_talk');
    expect(r.text).toContain(expected);
  });

  it('does not mistake a longer support question for small talk', () => {
    const r = answerFromKnowledge('Habari, nawezaje kujiunga na Jumuiya?');
    expect(r.featureKeys).toContain('communities_join_create');
    expect(r.text).toContain('Kutafuta, kujiunga au kufungua Jumuiya');
  });

  it('resolves a natural paraphrase through a reviewed intent without generating an answer', () => {
    const r = answerFromKnowledgeIntent('I want to tell people what happened today', 'create_post');
    expect(r?.answered).toBe(true);
    expect(r?.text).toContain('To publish a post');
    expect(r?.actionPage).toBe('Home');
  });

  it('includes the platform overview in the reviewed intent catalogue', () => {
    const candidates = getGuideIntentCandidates();
    expect(candidates.some((candidate) => candidate.key === 'platform_overview')).toBe(true);
  });


  it('explains what Kentexa is and what members can do', () => {
    const r = answerFromKnowledge('What can I do on Kentexa?');
    expect(r.answered).toBe(true);
    expect(r.featureKeys).toContain('platform_overview');
    expect(r.text).toContain('social commerce network');
  });

  it('teaches a broad Kentexa tour in Swahili and English', () => {
    const sw = answerFromKnowledge('Niefundishe kutumia Kentexa');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('kentexa_learning_tour');
    expect(sw.text).toContain('Soko na bidhaa');
    expect(sw.text).toContain('Jumuiya na Live');
    expect(sw.text).toContain('POS na usafirishaji');

    const en = answerFromKnowledge('Teach me Kentexa');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('kentexa_learning_tour');
    expect(en.text).toContain('Marketplace and products');
    expect(en.text).toContain('Series and articles');
  });

  it('includes the broad Kentexa learning tour in Ester intent candidates', () => {
    const candidates = getGuideIntentCandidates();
    expect(candidates.some((candidate) => candidate.key === 'kentexa_learning_tour')).toBe(true);
  });

  it('teaches users how to discover and read Kentexa Series and episodes', () => {
    const sw = answerFromKnowledge('Natafuta series za kusoma');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('series_and_reading');
    expect(sw.text).toContain('episode');
    expect(sw.text).toContain('mada');

    const en = answerFromKnowledge('Where can I read episodes?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('series_and_reading');
    expect(en.text).toContain('episode order');
  });

  it('gives practical seller shop improvement guidance in Swahili and English', () => {
    const sw = answerFromKnowledge('Niongezeje wateja dukani na kuuza zaidi Kentexa?');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('seller_shop_growth_basics');
    expect(sw.text).toContain('Tumia picha halisi');
    expect(sw.text).toContain('Jibu wateja kwa wakati');

    const en = answerFromKnowledge('How can I improve my Kentexa shop?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('seller_shop_growth_basics');
    expect(en.text).toContain('Build a clear catalogue');
    expect(en.text).toContain('Keep prices and stock accurate');
  });

  it('teaches service providers how to present and grow their services', () => {
    const sw = answerFromKnowledge('Nipateje wateja wa huduma na kuboresha huduma zangu?');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('service_provider_growth_basics');
    expect(sw.text).toContain('Kamilisha wasifu wa mtoa huduma');
    expect(sw.text).toContain('Jibu maombi kupitia Inbox');

    const en = answerFromKnowledge('How can I get more service customers?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('service_provider_growth_basics');
    expect(en.text).toContain('Complete your service-provider profile');
    expect(en.text).toContain('Respond through Inbox');
  });

  it('includes service-provider growth guidance in Ester intent candidates', () => {
    const candidates = getGuideIntentCandidates();
    expect(candidates.some((candidate) => candidate.key === 'service_provider_growth_basics')).toBe(true);
  });

  it('teaches community owners and creators how to grow healthy participation', () => {
    const sw = answerFromKnowledge('Nataka kukuza jumuiya yangu na kuongeza wanachama washiriki');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('community_creator_growth');
    expect(sw.text).toContain('Chagua lengo linaloeleweka');
    expect(sw.text).toContain('Shirikisha wanachama');

    const en = answerFromKnowledge('How can I build an active community?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('community_creator_growth');
    expect(en.text).toContain('Choose a clear purpose');
    expect(en.text).toContain('Invite participation');
  });

  it('includes community creator growth in Ester intent candidates', () => {
    const candidates = getGuideIntentCandidates();
    expect(candidates.some((candidate) => candidate.key === 'community_creator_growth')).toBe(true);
  });

  it('teaches Series and article creators how to plan and publish responsibly', () => {
    const sw = answerFromKnowledge('Nataka kuandika series Kentexa na kuchapisha episode');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('series_creator_basics');
    expect(sw.text).toContain('Panga muundo kabla ya kuchapisha');
    expect(sw.text).toContain('Usichapishe kazi ya mtu mwingine');

    const en = answerFromKnowledge('How do I publish my own series on Kentexa?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('series_creator_basics');
    expect(en.text).toContain('Plan the structure');
    expect(en.text).toContain('Respect rights to text, images, and sources');
  });

  it('includes Series creator guidance in Ester intent candidates', () => {
    const candidates = getGuideIntentCandidates();
    expect(candidates.some((candidate) => candidate.key === 'series_creator_basics')).toBe(true);
  });

  it('teaches buyers how to evaluate a seller and purchase safely', () => {
    const sw = answerFromKnowledge('Ninunueje salama Kentexa na kumkagua muuzaji?');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('buyer_smart_purchase');
    expect(sw.text).toContain('Kagua muuzaji');
    expect(sw.text).toContain('Tumia utaratibu rasmi wa oda');

    const en = answerFromKnowledge('How do I check a seller before buying safely?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('buyer_smart_purchase');
    expect(en.text).toContain('Check the seller');
    expect(en.text).toContain('Use the official order flow');
  });

  it('includes safe buying guidance in Ester intent candidates', () => {
    const candidates = getGuideIntentCandidates();
    expect(candidates.some((candidate) => candidate.key === 'buyer_smart_purchase')).toBe(true);
  });

  it('teaches delivery agents safe and reliable operating practices', () => {
    const sw = answerFromKnowledge('Nipe viwango vya kazi kwa wakala wa Kentexa');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('agent_service_standards');
    expect(sw.text).toContain('Thibitisha kila makabidhiano');

    const en = answerFromKnowledge('What are good delivery agent best practices?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('agent_service_standards');
    expect(en.text).toContain('Review before accepting');
  });

  it('teaches Super Agents safe parcel hub operations', () => {
    const sw = answerFromKnowledge('Uendeshaji wa hub ya mizigo kwa Super Agent');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('super_agent_hub_operations');
    expect(sw.text).toContain('Pokea mzigo kwa kufuata mfumo');

    const en = answerFromKnowledge('How do I manage my Kentexa parcel office?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('super_agent_hub_operations');
    expect(en.text).toContain('Store parcels securely');
  });

  it('teaches carriers reliable parcel transport practices', () => {
    const sw = answerFromKnowledge('Ushauri kwa msafirishaji wa Kentexa');
    expect(sw.answered).toBe(true);
    expect(sw.featureKeys).toContain('carrier_reliable_transport');
    expect(sw.text).toContain('Weka njia na bei sahihi');

    const en = answerFromKnowledge('What are carrier best practices on Kentexa?');
    expect(en.answered).toBe(true);
    expect(en.featureKeys).toContain('carrier_reliable_transport');
    expect(en.text).toContain('Keep routes and prices accurate');
  });

  it('gives the honest fallback while knowledge base version 0 is unapproved', () => {
    const r = answerFromKnowledge('POS ni nini?', FEATURES, 0);
    expect(r).toEqual({ answered: false, text: FALLBACK_SW, featureKeys: [] });
  });

  it('teaches a buyer how to find a product in numbered steps', () => {
    const r = answerFromKnowledge('Natafuta bidhaa kwenye Kentexa');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1. Fungua sehemu ya Tafuta');
    expect(r.text).toContain('6. Soma maelezo');
    expect(r.actionPage).toBe('Search');
  });

  it('teaches a buyer how to add a product to the cart', () => {
    const r = answerFromKnowledge('How do I add a product to cart?');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1. Open the product page');
    expect(r.text).toContain('6. Open Cart');
    expect(r.actionPage).toBe('Cart');
  });

  it('explains the complete product order journey, including guest checkout', () => {
    const r = answerFromKnowledge('How do I order a product on Kentexa?');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1. Open Search');
    expect(r.text).toContain('7. Choose whether the order is for you');
    expect(r.text).toContain('verifying the SMS code');
    expect(r.actionPage).toBe('Search');
  });

  it('explains how to find an existing product order', () => {
    const r = answerFromKnowledge('Where is my order?');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1. Open My Orders');
    expect(r.actionPage).toBe('MyOrders');
  });

  it('detects French for a French community question', () => {
    const r = answerFromKnowledge('rejoindre une communaute');
    expect(r.text).toContain('Pour trouver, rejoindre ou créer une communauté');
  });

  it('keeps English community questions in English', () => {
    const r = answerFromKnowledge('join a community');
    expect(r.text).toContain('To find, join, or create a Community');
  });

  it('teaches create_post in numbered steps', () => {
    const r = answerFromKnowledge("chapisha post");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('Home');
  });

  it('teaches communities_join_create in numbered steps', () => {
    const r = answerFromKnowledge("jiunge na jumuiya");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('JumuiyaHome');
  });

  it('teaches find_service in numbered steps', () => {
    const r = answerFromKnowledge("tafuta huduma");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('Services');
  });

  it('teaches classifieds in numbered steps', () => {
    const r = answerFromKnowledge("tangazo la kawaida");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('ClassifiedsPublic');
  });

  it('teaches inbox_messages in numbered steps', () => {
    const r = answerFromKnowledge("tuma ujumbe");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('SellerInbox');
  });

  it('teaches pos_record_sale in numbered steps', () => {
    const r = answerFromKnowledge("rekodi mauzo");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('Workspace');
  });

  it('teaches notifications in numbered steps', () => {
    const r = answerFromKnowledge("arifa zangu");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('Activity');
  });

  it('teaches live_discussions in numbered steps', () => {
    const r = answerFromKnowledge("jiunge live");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('Home');
  });

  it('teaches publish_product in numbered steps', () => {
    const r = answerFromKnowledge("weka bidhaa dukani");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('SellerDashboard');
  });

  it('teaches seller_manage_orders in numbered steps', () => {
    const r = answerFromKnowledge("shughulikia oda");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('SellerDashboard');
  });

  it('teaches resale_start in numbered steps', () => {
    const r = answerFromKnowledge("anza uza tena");
    expect(r.answered).toBe(true);
    expect(r.text).toContain('1.');
    expect(r.actionPage).toBe('UzaTena');
  });

  it('answers common POS questions and gives a useful next destination', () => {
    const r = answerFromKnowledge('Nawezaje kutumia POS kurekodi mauzo?');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('kurekodi mauzo');
    expect(r.featureKeys).toEqual(['pos']);
    expect(r.actionLabel).toBe('Angalia biashara zangu');
    expect(r.actionPage).toBe('MyBusinesses');
  });

  it('explains seller onboarding from the documented workflow', () => {
    const r = answerFromKnowledge('Nataka kuanza kuuza Kentexa');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('Wasifu → Fanya kazi na Kentexa → Muuzaji');
    expect(r.text).toContain('Kitambulisho');
    expect(r.text).toContain('TIN na BRELA');
    expect(r.actionPage).toBe('MyProfile');
  });

  it('answers parcel tracking in English', () => {
    const r = answerFromKnowledge('How do I track my parcel?');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('waybill number');
    expect(r.text).toContain('does not need a Kentexa account');
    expect(r.actionPage).toBe('TrackParcel');
    expect(r.actionLabel).toBe('Track Parcel');
  });

  it('opens the actual shipment form rather than sending the user to Home', () => {
    const r = answerFromKnowledge('How do I send a parcel?');
    expect(r.answered).toBe(true);
    expect(r.actionPage).toBe('SendShipment');
    expect(r.actionLabel).toBe('Send a Parcel');
  });

  it('uses French for a French service-publishing question and localizes the action', () => {
    const r = answerFromKnowledge('Comment publier un service sur Kentexa ?');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('Pour publier un service');
    expect(r.actionLabel).toBe('Ouvrir le profil');
  });

  it('answers recipient handover safety in French', () => {
    const r = answerFromKnowledge('Comment recevoir un colis au bureau ?');
    expect(r.answered).toBe(true);
    expect(r.text).toContain('code à six chiffres');
    expect(r.text).toContain('à l’avance');
  });

  it('does not answer an ambiguous question by guessing between topics', () => {
    const r = answerFromKnowledge('nataka huduma na biashara');
    expect(r.answered).toBe(false);
  });

  it('never uses claims from a feature marked for review, even if claims are present', () => {
    const r = answerFromKnowledge('uza tena ni nini', FEATURES, 1);
    expect(r).toEqual({ answered: false, text: FALLBACK_SW, featureKeys: [] });
  });

  it('keeps the catalogue approval state explicit and consistent', () => {
    expect(KB_VERSION).toBe(6);
    expect(KB_FEATURES.filter((feature) => feature.approvalStatus === 'approved')).toHaveLength(8);
    expect(KB_FEATURES.filter((feature) => feature.approvalStatus === 'needs_review')).toHaveLength(4);
    expect(KB_APPROVED_FEATURES.every((feature) => feature.approvalStatus === 'approved' && feature.approvedClaims.length > 0)).toBe(true);
  });


  it.each([
    ['How do I share something on Kentexa?', 'create_post', 'Home'],
    ['Where can I see customer orders?', 'seller_manage_orders', 'SellerDashboard'],
    ['I need someone to fix my sink', 'find_service', 'Services'],
    ['How can I contact the seller?', 'inbox_messages', 'SellerInbox'],
    ['What is the buying process?', 'place_product_order', 'Search'],
    ['When will my order arrive?', 'track_product_order', 'MyOrders'],
    ['I want to open an online business', 'seller_registration', 'MyProfile'],
    ['I need to deliver a package to someone', 'send_parcel', 'SendShipment'],
    ['Where is the package I sent?', 'track_parcel', 'TrackParcel'],
    ['Nataka kuweka bidhaa zangu', 'publish_product', 'SellerDashboard'],
    ['Natafuta fundi', 'find_service', 'Services'],
    ['Nawezaje kuwasiliana na biashara?', 'inbox_messages', 'SellerInbox'],
    ['Naangalia wapi oda nilizoweka?', 'track_product_order', 'MyOrders'],
    ['Nataka kufungua biashara Kentexa', 'seller_registration', 'MyProfile'],
    ['Comment proposer mes services', 'service_provider_registration', 'MyProfile'],
  ])('recognises natural phrasing: %s', (question, featureKey, actionPage) => {
    const r = answerFromKnowledge(question);
    expect(r.answered).toBe(true);
    expect(r.featureKeys).toContain(featureKey);
    expect(r.actionPage).toBe(actionPage);
  });

  it('keeps natural English service requests in English', () => {
    const r = answerFromKnowledge('I need someone to fix my sink');
    expect(r.text).toContain('To find a service on Kentexa');
  });

  it.each([
    ['Nimesahau nenosiri', 'account_access'],
    ['How can I create my account?', 'account_access'],
    ['Comment modifier mon profil', 'edit_profile'],
    ['How do I change my profile picture?', 'edit_profile'],
    ['Nataka kushare post', 'social_engagement'],
    ['How do I save a post?', 'social_engagement'],
    ['Naangalia Moments wapi?', 'moments'],
    ['How do I upload a moment?', 'moments'],
    ['Namfuataje mtu?', 'follow_people'],
    ['How do I follow a business?', 'follow_people'],
    ['Nataka kuweka biashara yangu', 'business_profile'],
    ['How do I create a business profile?', 'business_profile'],
    ['Nalipaje oda?', 'payment_guidance'],
    ['Is payment safe?', 'payment_guidance'],
    ['Linda akaunti yangu', 'privacy_safety'],
    ['How do I report an account?', 'privacy_safety'],
    ['Nahitaji msaada wa Kentexa', 'contact_support'],
    ['Contact Kentexa support', 'contact_support'],
    ['Duka langu halionekani', 'seller_verification'],
    ['Why is my shop not visible?', 'seller_verification'],
  ])('answers expanded customer-care question: %s', (question, featureKey) => {
    const r = answerFromKnowledge(question);
    expect(r.answered).toBe(true);
    expect(r.featureKeys).toContain(featureKey);
    expect(r.text.length).toBeGreaterThan(30);
  });

  it('gives a safe payment answer without inventing a payment method', () => {
    const r = answerFromKnowledge('How do I pay for my order?');
    expect(r.text).toContain('methods shown');
    expect(r.text).toContain('My Orders');
    expect(r.text).toContain('PIN');
  });

  it('does not answer an unrelated question with an expanded resource', () => {
    const r = answerFromKnowledge('What is the weather today?');
    expect(r.answered).toBe(false);
  });

  it('falls back when nothing in the question matches', () => {
    expect(answerFromKnowledge('hali ya hewa leo').answered).toBe(false);
  });
});
