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
 * Additional everyday journeys verified against the current ProductDetail and
 * ClassifiedsPublic screens. The AI may select only these reviewed lesson keys;
 * the user-facing answer always comes from this file.
 */
const LESSONS: Lesson[] = [
  {
    key: 'buyer_message_seller',
    phrases: [
      'message the seller', 'ask the seller a question', 'contact the product owner',
      'how do i talk to the seller', 'i want to ask before buying', 'can i chat with the seller',
      'nataka kumuuliza muuzaji', 'namtumiaje muuzaji ujumbe', 'nawezaje kuwasiliana na muuzaji',
      'naomba maelezo zaidi kabla ya kununua', 'nataka kuongea na mwenye bidhaa',
      'contacter le vendeur', 'envoyer un message au vendeur', 'poser une question au vendeur',
    ],
    answers: {
      sw: 'Unaweza kumuuliza muuzaji kabla ya kununua:\n1. Fungua ukurasa wa bidhaa unayotaka.\n2. Hakikisha jina na picha ni za bidhaa sahihi.\n3. Bonyeza **Tuma ujumbe** karibu na taarifa za muuzaji.\n4. Mazungumzo yatafunguka na kuhusishwa na bidhaa hiyo.\n5. Uliza kuhusu upatikanaji, hali ya bidhaa, vipimo au usafirishaji kabla ya kuagiza.\nUsitume PIN, nenosiri au code ya uthibitisho kwenye mazungumzo.',
      en: 'You can contact a seller before buying:\n1. Open the product you are interested in.\n2. Check that it is the correct product.\n3. Tap **Message Seller** near the seller details.\n4. A conversation opens and is linked to that product.\n5. Ask about availability, condition, specifications, or delivery before ordering.\nNever send your PIN, password, or verification code in a chat.',
      fr: 'Vous pouvez contacter le vendeur avant d’acheter :\n1. Ouvrez la fiche du produit qui vous intéresse.\n2. Vérifiez qu’il s’agit du bon produit.\n3. Touchez **Envoyer un message au vendeur** près de ses informations.\n4. Une conversation liée à ce produit s’ouvre.\n5. Demandez la disponibilité, l’état, les caractéristiques ou la livraison avant de commander.\nN’envoyez jamais votre code PIN, votre mot de passe ou un code de vérification dans une conversation.',
    },
  },
  {
    key: 'buyer_write_product_review',
    phrases: [
      'leave a review for a product', 'rate a product', 'write a product review',
      'how do i give a seller a rating', 'where can i comment on a product',
      'nataka kutoa maoni kuhusu bidhaa', 'nawekaje nyota kwenye bidhaa',
      'naandikaje review ya bidhaa', 'nimpeje muuzaji rating',
      'laisser un avis sur un produit', 'noter un produit', 'écrire un commentaire produit',
    ],
    answers: {
      sw: 'Kutoa tathmini ya bidhaa:\n1. Fungua ukurasa wa bidhaa husika.\n2. Nenda sehemu ya **Maoni/Tathmini (Reviews)**.\n3. Chagua kiwango cha nyota.\n4. Andika maoni yako kuhusu uzoefu wako.\n5. Tuma tathmini.\nUnahitaji kuingia kwenye akaunti ili kutuma tathmini. Andika maoni ya kweli kuhusu bidhaa uliyoipata.',
      en: 'To review a product:\n1. Open the product page.\n2. Go to **Reviews**.\n3. Choose a star rating.\n4. Write about your experience with the product.\n5. Submit your review.\nYou need to be logged in to submit a review. Keep it honest and based on your actual experience.',
      fr: 'Pour donner votre avis sur un produit :\n1. Ouvrez la fiche du produit.\n2. Accédez à la section **Avis**.\n3. Choisissez une note en étoiles.\n4. Décrivez votre expérience avec le produit.\n5. Envoyez votre avis.\nVous devez être connecté pour publier un avis. Restez honnête et décrivez votre expérience réelle.',
    },
  },
  {
    key: 'create_classified_listing',
    phrases: [
      'post a classified ad', 'create a classified listing', 'sell one item on kentexa',
      'list my used item', 'put something up for sale', 'i want to sell my phone',
      'how can i advertise one item', 'weka tangazo la kuuza', 'nataka kuuza kitu kimoja',
      'nawekaje tangazo la bidhaa', 'kuuza simu yangu kentexa', 'tangaza kitu changu',
      'publier une petite annonce', 'mettre un article en vente', 'vendre un objet sur kentexa',
    ],
    answers: {
      sw: 'Kuweka tangazo la kuuza kitu kimoja:\n1. Fungua **Matangazo** kwenye Kentexa.\n2. Bonyeza **Weka tangazo**.\n3. Jaza taarifa zinazoombwa kwenye fomu, kama kichwa, maelezo, picha na taarifa za bei/eneo zinapoombwa.\n4. Kagua tangazo lako kisha lichapishe.\nKwa tangazo la kawaida la kitu kimoja, huhitaji kwanza kuomba jukumu la Muuzaji wala kuthibitisha kitambulisho. Kitambulisho kilichothibitishwa kinahitajika kwa baadhi ya hatua zinazofuata, kama kutuma ankara au mzigo kutoka kwenye tangazo.',
      en: 'To list a single item for sale:\n1. Open **Classifieds** on Kentexa.\n2. Tap **Post an Ad**.\n3. Complete the fields shown, such as the title, description, photos, and price or location when requested.\n4. Review your listing and publish it.\nA normal one-off classified listing does not require you to first apply for the Seller role or verify your identity. Verified identity is required for some later actions, such as sending an invoice or parcel from the listing.',
      fr: 'Pour publier une annonce pour un seul article :\n1. Ouvrez **Petites annonces** sur Kentexa.\n2. Touchez **Publier une annonce**.\n3. Remplissez les champs affichés, comme le titre, la description, les photos et le prix ou le lieu lorsqu’ils sont demandés.\n4. Vérifiez votre annonce puis publiez-la.\nUne annonce classique pour un article ne nécessite pas de demander d’abord le rôle Vendeur ni de vérifier votre identité. Une identité vérifiée est nécessaire pour certaines actions ultérieures, comme envoyer une facture ou un colis depuis l’annonce.',
    },
    actionPage: 'ClassifiedsPublic',
    labels: { sw: 'Fungua Matangazo', en: 'Open Classifieds', fr: 'Ouvrir les petites annonces' },
  },
  {
    key: 'search_classified_listings',
    phrases: [
      'search classified ads', 'find an item in classifieds', 'filter classified listings',
      'search by location in classifieds', 'i cannot find an advert', 'look for used items',
      'natafutaje matangazo', 'tafuta kitu kwenye matangazo', 'chujaje matangazo kwa eneo',
      'sioni tangazo nililotafuta', 'natafuta bidhaa zilizotumika',
      'rechercher dans les petites annonces', 'filtrer les annonces par lieu',
      'trouver un article d’occasion',
    ],
    answers: {
      sw: 'Kutafuta tangazo kwenye Kentexa:\n1. Fungua **Matangazo**.\n2. Andika jina la kitu unachotafuta kwenye sehemu ya utafutaji.\n3. Unaweza kuchagua kundi la matangazo ili kupunguza matokeo.\n4. Utafutaji hutazama kichwa, maelezo, eneo na kundi la tangazo.\n5. Fungua tangazo linalofanana na unachotafuta na soma maelezo yake.\nKama huoni matokeo, jaribu neno jingine au ondoa kichujio cha kundi.',
      en: 'To find a classified listing on Kentexa:\n1. Open **Classifieds**.\n2. Enter the item name in the search field.\n3. Choose a category to narrow the results if useful.\n4. Search checks the listing title, description, location, and category.\n5. Open a matching listing and read its details.\nIf nothing appears, try a different search term or clear the category filter.',
      fr: 'Pour trouver une annonce sur Kentexa :\n1. Ouvrez **Petites annonces**.\n2. Saisissez le nom de l’article dans le champ de recherche.\n3. Choisissez une catégorie pour affiner les résultats si nécessaire.\n4. La recherche porte sur le titre, la description, le lieu et la catégorie.\n5. Ouvrez une annonce pertinente et lisez ses détails.\nSi aucun résultat n’apparaît, essayez un autre terme ou supprimez le filtre de catégorie.',
    },
    actionPage: 'ClassifiedsPublic',
    labels: { sw: 'Tafuta Matangazo', en: 'Search Classifieds', fr: 'Rechercher des annonces' },
  },
];

const normalise = (value: string) => value.toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ').trim();

function languageOf(value: string): Language {
  const q = normalise(value);
  if (/\b(comment|bonjour|colis|vendre|boutique|je|mon|ma|compte|suivre|recevoir|publier|entreprise|commande|panier|payer|livraison|messagerie|annonce|vendeur|avis|rechercher|article)\b/.test(q)) return 'fr';
  if (/\b(i|my|me|the|a|an|to|for|with|on|in|how|what|where|when|can|do|does|is|are|need|want|please|help|business|account|profile|follow|post|payment|order|seller|support|product|review|classified|listing|message|rate|search)\b/.test(q)) return 'en';
  return 'sw';
}

export function answerFromCommonQuestionResources(question: string): GuideAnswer | null {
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
    ...(lesson.actionPage ? { actionPage: lesson.actionPage, actionLabel: lesson.labels?.[language] } : {}),
  };
}

export function getCommonQuestionIntents(): Array<{ key: string; examples: string[] }> {
  return LESSONS.map((lesson) => ({ key: lesson.key, examples: lesson.phrases }));
}

export function answerFromCommonQuestionIntent(question: string, key: string): GuideAnswer | null {
  const lesson = LESSONS.find((item) => item.key === key);
  if (!lesson) return null;
  const language = languageOf(question);
  return {
    answered: true,
    text: lesson.answers[language],
    featureKeys: [lesson.key],
    ...(lesson.actionPage ? { actionPage: lesson.actionPage, actionLabel: lesson.labels?.[language] } : {}),
  };
}
