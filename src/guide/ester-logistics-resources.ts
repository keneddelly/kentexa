import type { GuideAnswer } from './guide-answer';

type Language = 'sw' | 'en' | 'fr';
type Lesson = {
  key: string;
  phrases: string[];
  answers: Record<Language, string>;
  actionPage?: string;
  labels?: Record<Language, string>;
};

/**
 * Verified logistics lessons sourced from docs/how-it-works/*.md.
 * Keep the operational details aligned with those guides; never infer live
 * availability, prices, arrival times, or the status of a user's shipment.
 */
const LESSONS: Lesson[] = [
  {
    key: 'sender_create_parcel',
    phrases: [
      'how do i send a parcel', 'send a package with kentexa', 'ship something to another city',
      'nataka kutuma mzigo', 'natumaje kifurushi', 'kutuma mzigo kentexa',
      'comment envoyer un colis', 'envoyer un paquet avec kentexa',
    ],
    answers: {
      sw: 'Kutuma mzigo kupitia Kentexa:\n1. Fungua Mwanzo na bonyeza Tuma Mzigo.\n2. Eleza unachotuma na uzito wa takriban, kisha Endelea.\n3. Weka eneo la Kutoka na Kwenda, kisha chagua njia inayoonyeshwa.\n4. Weka jina na simu ya mpokeaji.\n5. Kama umechagua wakala achukue mlangoni, weka mahali pa kuchukua na alama ya eneo.\n6. Kagua taarifa kisha Thibitisha Kifurushi.\n7. Hifadhi namba ya mzigo (waybill); itakusaidia kuufuatilia. Njia na chaguo hutegemea eneo na zinazopatikana wakati huo.',
      en: 'To send a parcel through Kentexa:\n1. Open Home and tap Send a Parcel.\n2. Describe the item and approximate weight, then continue.\n3. Enter the pickup and destination areas, then choose an option shown.\n4. Enter the recipient’s name and phone number.\n5. If you chose doorstep pickup, add the pickup location and a clear landmark.\n6. Review the details and confirm the parcel.\n7. Save the waybill number so you can track it. Options depend on the route and what is available at the time.',
      fr: 'Pour envoyer un colis avec Kentexa :\n1. Ouvrez Accueil et touchez Envoyer un colis.\n2. Décrivez l’objet et son poids approximatif, puis continuez.\n3. Indiquez le lieu de départ et la destination, puis choisissez une option affichée.\n4. Saisissez le nom et le numéro du destinataire.\n5. Si vous choisissez un enlèvement à domicile, indiquez le lieu et un repère clair.\n6. Vérifiez les informations puis confirmez le colis.\n7. Conservez le numéro de bordereau pour suivre le colis. Les options dépendent de l’itinéraire et des disponibilités.',
    },
    actionPage: 'SendShipment',
    labels: { sw: 'Tuma Mzigo', en: 'Send a Parcel', fr: 'Envoyer un colis' },
  },
  {
    key: 'sender_request_pickup',
    phrases: [
      'ask an agent to collect my parcel', 'book a parcel pickup', 'agent pickup from my home',
      'nawezaje kuombewa wakala achukue mzigo', 'wakala aje kuchukua mzigo', 'omba kuchukuliwa mzigo',
      'demander un enlèvement de colis', 'un agent vient chercher mon colis',
    ],
    answers: {
      sw: 'Kuomba wakala achukue mzigo:\n1. Fungua Mizigo Yangu na chagua mzigo husika.\n2. Bonyeza Njoo chukua mzigo ikiwa ombi halijatumwa.\n3. Wakala aliye karibu huarifiwa kwanza. Akikubali, utaona jina na simu yake.\n4. Mpe namba ya siri ya kukabidhi akiwa amefika na yuko tayari kuchukua mzigo.\n5. Kama hakuna pin ya eneo, wakala atakupigia simu.\nUsimpe mtu namba ya kukabidhi kabla hajafika. Kama wakala atashindwa, kazi inaweza kupewa wakala mwingine.',
      en: 'To request an agent pickup:\n1. Open My Parcels and select the parcel.\n2. Tap Request Pickup if a request has not already been sent.\n3. A nearby agent is notified first. If one accepts, you can see their name and phone number.\n4. Share the handover code only when the agent has arrived and is ready to collect the parcel.\n5. If there is no location pin, the agent will call you.\nNever share the handover code before the agent arrives. If an agent cannot complete the pickup, the job may be offered to another agent.',
      fr: 'Pour demander un enlèvement par un agent :\n1. Ouvrez Mes colis et sélectionnez le colis.\n2. Touchez Demander un enlèvement si la demande n’a pas déjà été envoyée.\n3. Un agent proche est averti en premier. S’il accepte, son nom et son numéro apparaissent.\n4. Communiquez le code de remise uniquement lorsque l’agent est arrivé et prêt à prendre le colis.\n5. Sans position GPS, l’agent vous appellera.\nNe communiquez jamais le code avant son arrivée. Si l’agent ne peut pas effectuer l’enlèvement, la mission peut être proposée à un autre agent.',
    },
    actionPage: 'TrackParcel',
    labels: { sw: 'Mizigo Yangu', en: 'My Parcels', fr: 'Mes colis' },
  },
  {
    key: 'receiver_track_parcel',
    phrases: [
      'track my parcel', 'where is my package', 'track a waybill number',
      'nafuatiliaje mzigo', 'mzigo wangu umefika wapi', 'namba ya mzigo',
      'suivre mon colis', 'où est mon colis', 'suivre un numéro de bordereau',
    ],
    answers: {
      sw: 'Kufuatilia mzigo:\n1. Fungua ukurasa wa Kufuatilia Mzigo wa Kentexa.\n2. Andika namba ya mzigo (waybill) uliyopewa kwa SMS au risiti.\n3. Bonyeza Tafuta ili kuona hatua iliyofikiwa.\nMpokeaji hahitaji akaunti ya Kentexa. Ester hawezi kuona hali ya mzigo wako moja kwa moja hapa; tumia namba hiyo kwenye ukurasa wa ufuatiliaji.',
      en: 'To track a parcel:\n1. Open Kentexa’s Track Parcel page.\n2. Enter the waybill number from your SMS or receipt.\n3. Submit it to see the latest recorded shipment stage.\nThe recipient does not need a Kentexa account. I cannot see your parcel’s live status in this chat, so use the tracking page with your waybill number.',
      fr: 'Pour suivre un colis :\n1. Ouvrez la page Suivre un colis de Kentexa.\n2. Saisissez le numéro de bordereau reçu par SMS ou sur le reçu.\n3. Validez pour voir la dernière étape enregistrée.\nLe destinataire n’a pas besoin d’un compte Kentexa. Je ne peux pas consulter ici le statut en direct de votre colis ; utilisez la page de suivi avec votre numéro.',
    },
    actionPage: 'TrackParcel',
    labels: { sw: 'Fuatilia Mzigo', en: 'Track Parcel', fr: 'Suivre le colis' },
  },
  {
    key: 'receiver_collect_parcel',
    phrases: [
      'how do i collect a parcel from the office', 'pickup parcel at kentexa office', 'six digit handover code',
      'nachukuaje mzigo ofisini', 'nimepata sms ya namba sita', 'code ya kuchukua mzigo',
      'comment retirer un colis au bureau', 'code à six chiffres colis',
    ],
    answers: {
      sw: 'Kuchukua mzigo kwenye ofisi ya Kentexa:\n1. Nenda kwenye ofisi iliyoonyeshwa kuwa mzigo umefika, ukiwa na namba ya mzigo.\n2. Mhudumu atatuma SMS yenye code ya tarakimu 6 kwenye simu yako.\n3. Mpe code hiyo ukiwa ofisini na mzigo ukiwa mbele yako.\n4. Kama ni malipo wakati wa kupokea, lipa kiasi kilichobaki kabla ya kukabidhiwa.\nUsimpe mtu code kabla hujafika na kuona mzigo.',
      en: 'To collect a parcel from a Kentexa office:\n1. Go to the office shown for the parcel, with your waybill number.\n2. The staff member sends a six-digit code to your phone by SMS.\n3. Give the code only when you are at the office and the parcel is in front of you.\n4. If it is a pay-on-delivery parcel, pay the remaining amount before handover.\nDo not share the code before you arrive and see the parcel.',
      fr: 'Pour retirer un colis dans un bureau Kentexa :\n1. Rendez-vous au bureau indiqué avec votre numéro de bordereau.\n2. L’employé envoie un code à six chiffres par SMS sur votre téléphone.\n3. Communiquez ce code uniquement lorsque vous êtes au bureau et que le colis est devant vous.\n4. Pour un colis payable à la livraison, réglez le solde avant la remise.\nNe communiquez pas le code avant votre arrivée et avant d’avoir vu le colis.',
    },
    actionPage: 'TrackParcel',
    labels: { sw: 'Fuatilia Mzigo', en: 'Track Parcel', fr: 'Suivre le colis' },
  },
  {
    key: 'agent_workflow',
    phrases: [
      'how do i work as a delivery agent', 'how to accept parcel pickup jobs', 'agent delivery dashboard',
      'nafanyaje kazi kama wakala', 'napokeaje kazi za kuchukua mizigo', 'kuwa wakala wa kentexa',
      'comment travailler comme agent de livraison', 'accepter des missions de colis',
    ],
    answers: {
      sw: 'Kazi za wakala wa Kentexa:\n1. Baada ya ombi lako la Wakala kuidhinishwa, fungua Wasifu → Fanya kazi na Kentexa → Wakala → Nenda Dashibodini.\n2. Weka kituo chako na uingie online ili upokee kazi.\n3. Kwenye Kazi za kuchukua mizigo, fungua kazi na bonyeza Kubali kazi hii.\n4. Baada ya kukubali ndipo utaona pin na mawasiliano ya mtumaji.\n5. Ukiwa na mtumaji, thibitisha kuchukua kwa kutumia code ya tarakimu 6.\n6. Peleka mzigo ofisini na thibitisha umefika, au mpelekee mpokeaji na uthibitishe kwa code yake.\nUsikubali kazi usiyoweza kutekeleza; ukishindwa, tumia chaguo la Siwezi kufika.',
      en: 'A Kentexa delivery agent’s basic workflow:\n1. After your Agent application is approved, open Profile → Work with Kentexa → Agent → Go to Dashboard.\n2. Set your starting point and go online to receive jobs.\n3. In Pickup Jobs, open a job and tap Accept This Job.\n4. Only after accepting will you see the sender’s map pin and contact details.\n5. At pickup, verify collection with the six-digit sender code.\n6. Take the parcel to an office and confirm arrival, or deliver it to the recipient and verify handover with their code.\nDo not accept a job you cannot complete. If you cannot attend, use the Cannot Attend option.',
      fr: 'Parcours de base d’un agent de livraison Kentexa :\n1. Après l’approbation de votre demande, ouvrez Profil → Travailler avec Kentexa → Agent → Tableau de bord.\n2. Définissez votre point de départ et passez en ligne pour recevoir des missions.\n3. Dans Missions d’enlèvement, ouvrez une mission et touchez Accepter.\n4. Ce n’est qu’après acceptation que vous voyez la position et les coordonnées de l’expéditeur.\n5. Au ramassage, confirmez la prise en charge avec le code à six chiffres de l’expéditeur.\n6. Déposez le colis dans un bureau et confirmez l’arrivée, ou livrez-le au destinataire et vérifiez la remise avec son code.\nN’acceptez pas une mission que vous ne pouvez pas effectuer. Si nécessaire, utilisez l’option Je ne peux pas venir.',
    },
    actionPage: 'MyProfile',
    labels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
  },
  {
    key: 'office_workflow',
    phrases: [
      'how does a kentexa parcel office work', 'how to become a super agent', 'receive and hand over parcels office',
      'ofisi ya kentexa inafanyaje kazi', 'kuwa super agent', 'napokeaje na kukabidhi mizigo ofisini',
      'comment fonctionne un bureau de colis kentexa', 'devenir super agent',
    ],
    answers: {
      sw: 'Ofisi (Super Agent) ya Kentexa hupokea, huhifadhi na kukabidhi mizigo au kuituma ofisi nyingine. Kuomba, fungua Wasifu → Fanya kazi na Kentexa → Ofisi (Super Agent), jaza jina la hub na eneo halisi la GPS, kisha tuma ombi. Kitambulisho lazima kithibitishwe na Kentexa iidhinishe ofisi kabla haijaonekana kwa wateja. Baada ya kuidhinishwa, dashibodi hutumika kupokea mizigo, kutoa risiti, kutuma mizigo ofisi nyingine na kumkabidhi mpokeaji kwa code ya SMS ya tarakimu 6.',
      en: 'A Kentexa Office (Super Agent) receives, stores, hands over, and forwards parcels to other offices. To apply, open Profile → Work with Kentexa → Office (Super Agent), enter the hub name and precise GPS location, then submit. The owner’s identity must be verified and Kentexa must approve the office before customers can see it. Once approved, the dashboard is used to receive parcels, issue receipts, forward parcels to another office, and hand parcels to recipients using a six-digit SMS code.',
      fr: 'Un bureau Kentexa (Super Agent) reçoit, conserve, remet et réexpédie les colis vers d’autres bureaux. Pour postuler, ouvrez Profil → Travailler avec Kentexa → Bureau (Super Agent), saisissez le nom du point relais et sa position GPS précise, puis envoyez la demande. L’identité du responsable doit être vérifiée et Kentexa doit approuver le bureau avant qu’il soit visible. Après approbation, le tableau de bord sert à recevoir les colis, émettre des reçus, les transférer vers un autre bureau et les remettre aux destinataires avec un code SMS à six chiffres.',
    },
    actionPage: 'MyProfile',
    labels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
  },
  {
    key: 'carrier_workflow',
    phrases: [
      'i own a bus and want to transport parcels', 'how do carriers set route prices', 'register a bus for cargo',
      'nina basi nataka kusafirisha mizigo', 'nawekaje bei ya njia kwa msafirishaji', 'kusafirisha mizigo kati ya miji',
      'je possède un bus pour transporter des colis', 'comment fixer le tarif d’un itinéraire',
    ],
    answers: {
      sw: 'Msafirishaji wa Kentexa ni mwenye basi, lori au van anayebeba mizigo kati ya miji. Kuomba, fungua Wasifu → Fanya kazi na Kentexa → Msafirishaji, jaza aina ya gari, jina la biashara, namba ya gari, uwezo wa kubeba na njia kuu, kisha tuma ombi. Baada ya kitambulisho kuthibitishwa na kuidhinishwa, fungua dashibodi → Njia → Weka bei ya njia yako. Unaweza kuweka bei kwa kilo au bei ya chini. Boda na courier hujiunga kama Wakala, si Msafirishaji.',
      en: 'A Kentexa Carrier is a bus, truck, or van operator moving parcels between cities. To apply, open Profile → Work with Kentexa → Carrier, enter the vehicle type, transport business name, registration number, capacity, and main route, then submit. After identity verification and approval, open Dashboard → Routes → Set Your Route Price. You can set a price per kilogram or a minimum price. Motorbike and courier operators apply as Agents, not Carriers.',
      fr: 'Un transporteur Kentexa est un opérateur de bus, camion ou van qui transporte des colis entre les villes. Pour postuler, ouvrez Profil → Travailler avec Kentexa → Transporteur, indiquez le type de véhicule, le nom de l’entreprise, l’immatriculation, la capacité et l’itinéraire principal, puis envoyez la demande. Après vérification d’identité et approbation, ouvrez Tableau de bord → Itinéraires → Définir le tarif. Vous pouvez fixer un prix au kilo ou un prix minimum. Les motos et coursiers s’inscrivent comme Agents, pas comme Transporteurs.',
    },
    actionPage: 'MyProfile',
    labels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
  },
];

const normalise = (value: string) => value.toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ').trim();

function languageOf(value: string): Language {
  const q = normalise(value);
  if (/\b(comment|bonjour|colis|vendre|boutique|je|mon|ma|compte|suivre|recevoir|publier|entreprise|mot|commande|panier|payer|livraison|messagerie|signaler|bloquer|envoyer|retirer|bureau|transporteur)\b/.test(q)) return 'fr';
  if (/\b(i|my|me|the|a|an|to|for|with|on|in|how|what|where|when|can|do|does|is|are|need|want|please|help|business|account|profile|follow|post|payment|order|seller|support|parcel|package|track|agent|carrier|office|pickup|delivery|bus|truck)\b/.test(q)) return 'en';
  return 'sw';
}

export function answerFromLogisticsResources(question: string): GuideAnswer | null {
  const q = normalise(question);
  const matches = LESSONS.map((lesson) => ({
    lesson,
    score: lesson.phrases.reduce((score, phrase) => {
      const p = normalise(phrase);
      return score + (q.includes(p) ? p.split(' ').length : 0);
    }, 0),
  })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
  if (!matches.length || (matches.length > 1 && matches[0].score === matches[1].score)) return null;
  const { lesson } = matches[0];
  const language = languageOf(question);
  return {
    answered: true,
    text: lesson.answers[language],
    featureKeys: [lesson.key],
    ...(lesson.actionPage ? {
      actionPage: lesson.actionPage,
      actionLabel: lesson.labels?.[language],
    } : {}),
  };
}

export function getLogisticsResourceIntents(): Array<{ key: string; examples: string[] }> {
  return LESSONS.map((lesson) => ({ key: lesson.key, examples: lesson.phrases.slice(0, 10) }));
}

export function answerFromLogisticsResourceIntent(question: string, key: string): GuideAnswer | null {
  const lesson = LESSONS.find((item) => item.key === key);
  if (!lesson) return null;
  const language = languageOf(question);
  return {
    answered: true,
    text: lesson.answers[language],
    featureKeys: [lesson.key],
    ...(lesson.actionPage ? {
      actionPage: lesson.actionPage,
      actionLabel: lesson.labels?.[language],
    } : {}),
  };
}
