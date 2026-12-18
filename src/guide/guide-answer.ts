import { KB_APPROVED_FEATURES, KB_VERSION } from '../growth/knowledge/kentexa-features';
import { answerFromExtendedResources, answerFromExtendedResourceIntent, getExtendedResourceIntents } from './ester-knowledge-resources';
import { answerFromLogisticsResources, answerFromLogisticsResourceIntent, getLogisticsResourceIntents } from './ester-logistics-resources';
import { answerFromCommonQuestionResources, answerFromCommonQuestionIntent, getCommonQuestionIntents } from './ester-common-questions';

type Language = 'sw' | 'en' | 'fr';
type KnowledgeEntry = {
  key: string;
  keywords: string[];
  answers: Record<Language, string>;
  actionLabel?: string;
  actionLabels?: Record<Language, string>;
  actionPage?: string;
};

const FEATURE_KEYWORDS: Record<string, string[]> = {
  storefront: ['duka', 'storefront', 'shop', 'biashara yangu', 'business profile', 'business page', 'fungua biashara', 'boutique', 'profil entreprise'],
  pos: ['pos', 'mauzo', 'till', 'risiti', 'stoo', 'sales', 'receipt', 'stock', 'caisse'],
  resale: ['uza tena', 'resale', 'vitu vilivyotumika', 'second hand', 'used items', 'occasion'],
  service_provider: ['huduma', 'service', 'mtoa huduma', 'service provider', 'prestataire'],
  communities: ['jumuiya', 'community', 'communities', 'kikundi', 'group', 'groupe'],
  inbox: ['inbox', 'ujumbe', 'message', 'meseji', 'chat', 'messages', 'boite de reception'],
  live: ['live', 'moja kwa moja', 'mjadala', 'discussion', 'direct'],
  alerts: ['arifa', 'notification', 'alert', 'taarifa', 'notifications'],
};

const FEATURE_TRANSLATIONS: Record<string, Record<Language, string>> = {
  storefront: {
    sw: 'Duka lako la mtandaoni linaonyesha bidhaa zako, huduma na mawasiliano kwa wateja.',
    en: 'Your online storefront displays your products, services, and contact details so customers can discover and reach your business.',
    fr: 'Votre vitrine en ligne présente vos produits, vos services et vos coordonnées afin que les clients puissent découvrir votre activité et vous contacter.',
  },
  pos: {
    sw: 'POS inakusaidia kurekodi mauzo, kutoa risiti na kuona stoo yako ukiwa dukani.',
    en: 'Kentexa POS helps you record sales, issue receipts, and keep track of your shop stock.',
    fr: 'Le POS de Kentexa vous aide à enregistrer les ventes, émettre des reçus et suivre le stock de votre boutique.',
  },
  resale: {
    sw: 'Uza Tena ni sehemu ya kuuza au kununua vitu vilivyotumika kwa bei nafuu.',
    en: 'Uza Tena is a place to buy or sell pre-owned items at affordable prices.',
    fr: 'Uza Tena est un espace où acheter ou vendre des articles d’occasion à des prix abordables.',
  },
  service_provider: {
    sw: 'Wasifu wa mtoa huduma unaonyesha huduma zako, eneo na mapitio ya wateja.',
    en: 'A service-provider profile presents your services, service area, and customer reviews.',
    fr: 'Le profil d’un prestataire présente ses services, sa zone d’intervention et les avis des clients.',
  },
  communities: {
    sw: 'Jumuiya ni makundi ya watu wenye maslahi yanayofanana kwenye Kentexa.',
    en: 'Kentexa Communities bring together people who share similar interests.',
    fr: 'Les communautés Kentexa rassemblent des personnes qui partagent des centres d’intérêt.',
  },
  inbox: {
    sw: 'Inbox ni mahali pa ujumbe wako kutoka kwa wateja, wauzaji na Kentexa.',
    en: 'Your Inbox is where you can find conversations with customers, sellers, and Kentexa.',
    fr: 'Votre boîte de réception regroupe vos conversations avec les clients, les vendeurs et Kentexa.',
  },
  live: {
    sw: 'Live ni mjadala wa moja kwa moja kwenye Kentexa, unaofungwa wenyewe mwisho wa muda.',
    en: 'Live is a real-time discussion on Kentexa that closes automatically when its scheduled time ends.',
    fr: 'Live est une discussion en temps réel sur Kentexa qui se clôt automatiquement à la fin de la durée prévue.',
  },
  alerts: {
    sw: 'Arifa hukusaidia kupata taarifa kuhusu oda, ujumbe na shughuli zako.',
    en: 'Notifications help you stay informed about orders, messages, and activity on your account.',
    fr: 'Les notifications vous informent des commandes, des messages et de l’activité de votre compte.',
  },
};

const KNOWLEDGE: KnowledgeEntry[] = [
  {
    key: 'publish_product',
    keywords: ["weka bidhaa dukani","chapisha bidhaa","ongeza bidhaa dukani","publish a product","list a product for sale","add product to my shop","publier un produit","ajouter un produit a ma boutique", "how do i upload products", "how can i add items to my shop", "put products in my online store", "add something for sale", "nataka kuweka bidhaa zangu", "nawekaje bidhaa zangu", "jinsi ya kupakia bidhaa", "ajouter des articles a ma boutique", "comment mettre mes produits en vente"],
    answers: { sw: "Kuweka bidhaa kwenye duka lako:\n1. Fungua Wasifu wako wa biashara na uende kwenye Bidhaa Zangu.\n2. Chagua kuongeza bidhaa mpya.\n3. Andika jina la bidhaa.\n4. Chagua kundi na aina ndogo ya bidhaa.\n5. Jaza maelezo, bei ya kuuza na idadi ya stoo.\n6. Ongeza picha zinazohitajika na taarifa nyingine zinazoombwa.\n7. Kagua taarifa zote kisha hifadhi au chapisha bidhaa.\n8. Ikiwa akaunti au kitambulisho chako bado hakijathibitishwa, fuata ujumbe wa uthibitisho unaoonyeshwa.", en: "To add a product to your shop:\n1. Open your business profile and go to My Products.\n2. Choose to add a new product.\n3. Enter the product name.\n4. Select its category and subcategory.\n5. Add the description, selling price, and stock quantity.\n6. Upload the required photos and complete any other requested details.\n7. Review the information, then save or publish the product.\n8. If your account or identity is not yet verified, follow the verification message shown.", fr: "Pour ajouter un produit à votre boutique :\n1. Ouvrez le profil de votre entreprise et accédez à Mes produits.\n2. Choisissez Ajouter un produit.\n3. Saisissez le nom du produit.\n4. Sélectionnez sa catégorie et sa sous-catégorie.\n5. Ajoutez la description, le prix de vente et la quantité en stock.\n6. Téléversez les photos requises et renseignez les autres informations demandées.\n7. Vérifiez les informations puis enregistrez ou publiez le produit.\n8. Si votre compte ou votre identité n’est pas encore vérifié, suivez le message de vérification affiché." },
    actionLabels: { sw: "Bidhaa Zangu", en: "My Products", fr: "Mes produits" },
    actionPage: 'SellerDashboard',
  },
  {
    key: 'seller_manage_orders',
    keywords: ["shughulikia oda","simamia oda za wateja","maagizo ya wateja","manage customer orders","seller orders","process an order","handle orders","gerer les commandes","traiter une commande", "where can i see customer orders", "where do new orders appear", "a customer has ordered from me", "how do i fulfil an order", "nina oda mpya", "naona wapi oda za wateja", "ninawezaje kushughulikia oda", "où voir les commandes clients"],
    answers: { sw: "Kusimamia oda za wateja kama muuzaji:\n1. Fungua Dashibodi ya Muuzaji.\n2. Chagua Maagizo (Seller Orders).\n3. Fungua oda unayotaka kushughulikia.\n4. Soma bidhaa, kiasi, taarifa za mpokeaji na njia ya usafirishaji iliyoagizwa.\n5. Fuata hatua ya oda inayoonyeshwa, kama kuandaa bidhaa au kuthibitisha malipo.\n6. Ikiwa unatuma mzigo, chagua njia ya usafirishaji inayopatikana na jaza taarifa au namba ya ufuatiliaji inapohitajika.\n7. Hifadhi mabadiliko na tumia Inbox kuwasiliana na mteja ikiwa unahitaji ufafanuzi.", en: "To manage customer orders as a seller:\n1. Open Seller Dashboard.\n2. Choose Orders (Seller Orders).\n3. Open the order you need to handle.\n4. Review the items, quantities, recipient details, and selected delivery method.\n5. Follow the next action shown for that order, such as preparing the item or confirming payment.\n6. If you are shipping it, choose an available shipping method and enter delivery or tracking details when required.\n7. Save the update and use Inbox to contact the customer if clarification is needed.", fr: "Pour gérer les commandes des clients en tant que vendeur :\n1. Ouvrez le tableau de bord du vendeur.\n2. Choisissez Commandes.\n3. Ouvrez la commande à traiter.\n4. Vérifiez les articles, les quantités, les coordonnées du destinataire et le mode de livraison choisi.\n5. Suivez l’action indiquée pour cette commande, par exemple préparer l’article ou confirmer le paiement.\n6. Pour expédier la commande, choisissez un mode disponible et renseignez les informations de livraison ou de suivi lorsqu’elles sont demandées.\n7. Enregistrez la mise à jour et utilisez la messagerie pour contacter le client si nécessaire." },
    actionLabels: { sw: "Dashibodi ya Muuzaji", en: "Seller Dashboard", fr: "Tableau de bord vendeur" },
    actionPage: 'SellerDashboard',
  },
  {
    key: 'resale_start',
    keywords: ["anza uza tena","kujiunga uza tena","uza tena","resell on kentexa","become a reseller","how does resale work","start reselling","devenir revendeur","revendre sur kentexa", "how can i sell other people's products", "earn commission by selling products", "how do i become a reseller on kentexa", "nataka kuwa reseller", "kuuza bidhaa za watu wengine", "napataje faida kwa kuuza bidhaa za wengine", "comment devenir revendeur sur kentexa"],
    answers: { sw: "Kuanza kuuza tena kupitia Kentexa:\n1. Fungua ukurasa wa Uza Tena.\n2. Bonyeza Jiunge bure ikiwa bado hujajiunga.\n3. Thibitisha namba ya simu na ukubali kanuni zinazoonyeshwa.\n4. Fungua Bidhaa za Kuuza na chagua bidhaa kutoka kwenye maduka yanayoshiriki.\n5. Angalia bei ya duka na weka bei yako ya kuuza; tofauti ndiyo faida yako.\n6. Tengeneza kiungo cha bidhaa yako na kishiriki kwa wateja, kwa mfano WhatsApp Status.\n7. Duka ndilo linaloshughulikia bidhaa, kufikisha oda na kupokea malipo ya mteja.\n8. Baada ya mteja kupokea bidhaa, fuatilia Faida Zangu. Duka linapaswa kukulipa ndani ya siku 3; thibitisha unapopokea.", en: "To start reselling through Kentexa:\n1. Open the Uza Tena page.\n2. Tap Join Free if you have not joined yet.\n3. Verify your phone number and accept the displayed rules.\n4. Open Products to Sell and choose an item from a participating shop.\n5. Check the shop's price and set your own selling price; the difference is your profit.\n6. Create your product link and share it with customers, for example on WhatsApp Status.\n7. The shop handles the product, fulfils the order, and receives the customer's payment.\n8. After the customer receives the item, check My Profits. The shop should pay your profit within 3 days; confirm when you receive it.", fr: "Pour commencer à revendre avec Kentexa :\n1. Ouvrez la page Uza Tena.\n2. Touchez Rejoindre gratuitement si vous n’êtes pas encore inscrit.\n3. Vérifiez votre numéro de téléphone et acceptez les règles affichées.\n4. Ouvrez Produits à vendre et choisissez un article d’une boutique participante.\n5. Consultez le prix de la boutique et fixez votre prix de vente ; la différence constitue votre bénéfice.\n6. Créez le lien du produit et partagez-le avec vos clients, par exemple dans votre statut WhatsApp.\n7. La boutique fournit le produit, prépare la commande et reçoit le paiement du client.\n8. Après réception par le client, consultez Mes bénéfices. La boutique doit vous verser votre bénéfice dans les 3 jours ; confirmez lorsque vous l’avez reçu." },
    actionLabels: { sw: "Anza Uza Tena", en: "Start Uza Tena", fr: "Commencer Uza Tena" },
    actionPage: 'UzaTena',
  },
  {
    key: 'create_post',
    keywords: ["chapisha post","andika post","weka post","tengeneza post","create a post","publish a post","write a post","post on kentexa","publier un post","creer une publication", "how do i share something on kentexa", "how can i write on my feed", "share an update", "publish something on my profile", "nataka kushare kitu", "nawezaje kuweka kitu kwenye mwanzo", "comment partager quelque chose"],
    answers: {
      sw: "Kuchapisha post kwenye Mwanzo:\n1. Fungua Mwanzo (Home).\n2. Gusa kitufe cha Tengeneza (+).\n3. Chagua aina ya chapisho inayopatikana.\n4. Andika ujumbe wako na ongeza picha ikiwa unahitaji.\n5. Kagua maandishi na picha kabla ya kutuma.\n6. Bonyeza Chapisha.\n7. Rudi Mwanzo kuona chapisho lako. Unaweza kushiriki, kupenda na kujibu machapisho ya wengine.",
      en: "To publish a post:\n1. Open Home.\n2. Tap Create (+).\n3. Choose an available post type.\n4. Write your message and add photos if needed.\n5. Review the text and photos.\n6. Tap Publish.\n7. Return to Home to see your post. You can also like, comment on, and share other posts.",
      fr: "Pour publier une publication :\n1. Ouvrez Accueil.\n2. Touchez Créer (+).\n3. Choisissez un type de publication disponible.\n4. Rédigez votre message et ajoutez des photos si nécessaire.\n5. Vérifiez le texte et les photos.\n6. Touchez Publier.\n7. Revenez à l’accueil pour voir votre publication. Vous pouvez aussi aimer, commenter et partager celles des autres.",
    },
    actionLabels: { sw: "Fungua Mwanzo", en: "Open Home", fr: "Ouvrir l’accueil" },
    actionPage: 'Home',
  },
  {
    key: 'communities_join_create',
    keywords: ["jiunge na jumuiya","fungua jumuiya","tengeneza jumuiya","join a community","create a community","start a community","community on kentexa","rejoindre une communaute","creer une communaute", "where do people discuss topics", "find people with the same interests", "join a group about a topic", "start my own group", "natafuta watu wenye interest kama zangu", "nawezaje kupata vikundi", "comment trouver un groupe qui m'interesse"],
    answers: {
      sw: "Kutafuta, kujiunga au kufungua Jumuiya:\n1. Fungua Jumuiya kutoka sehemu ya Mwanzo.\n2. Chunguza jumuiya zilizopo au tafuta mada unayoipenda.\n3. Fungua jumuiya ili kusoma lengo, kanuni na mijadala yake.\n4. Bonyeza Jiunge. Ikiwa jumuiya inahitaji ombi, subiri uamuzi wa msimamizi.\n5. Ukiwa mwanachama, shiriki mijadala, uliza swali au piga kura kulingana na chaguo linaloonekana.\n6. Kufungua jumuiya yako, chagua Fungua Jumuiya, jaza jina, lengo, mada na kanuni za hiari, kisha tuma.",
      en: "To find, join, or create a Community:\n1. Open Communities from Home.\n2. Browse available communities or look for a topic you care about.\n3. Open a community and read its purpose, rules, and discussions.\n4. Tap Join. If approval is required, wait for the community moderator.\n5. As a member, take part in discussions, ask a question, or vote where those options are available.\n6. To create one, choose Create Community, enter its name, purpose, topic, and optional rules, then submit.",
      fr: "Pour trouver, rejoindre ou créer une communauté :\n1. Ouvrez Communautés depuis l’accueil.\n2. Parcourez les communautés ou recherchez un sujet qui vous intéresse.\n3. Ouvrez une communauté et lisez son objectif, ses règles et ses discussions.\n4. Touchez Rejoindre. Si une approbation est requise, attendez la décision du modérateur.\n5. En tant que membre, participez aux discussions, posez une question ou votez lorsque ces options sont proposées.\n6. Pour en créer une, choisissez Créer une communauté, indiquez son nom, son objectif, son sujet et éventuellement ses règles, puis envoyez.",
    },
    actionLabels: { sw: "Gundua Jumuiya", en: "Explore Communities", fr: "Découvrir les communautés" },
    actionPage: 'JumuiyaHome',
  },
  {
    key: 'find_service',
    keywords: ["tafuta huduma","kutafuta huduma","find a service","search services","hire a service provider","look for a service","chercher un service","trouver un prestataire", "i need someone to fix my", "find a professional near me", "look for a technician", "i need a plumber", "natafuta fundi", "nahitaji mtu wa kunifanyia kazi", "nipate wapi mtoa huduma", "je cherche un professionnel"],
    answers: {
      sw: "Kutafuta huduma kwenye Kentexa:\n1. Fungua Tafuta (Soko).\n2. Chagua sehemu ya Huduma au fungua ukurasa wa Huduma.\n3. Chagua kundi la huduma au tafuta kwa maneno.\n4. Linganisha maelezo, eneo, bei au aina ya bei na mapitio yanayoonekana.\n5. Fungua tangazo la mtoa huduma unayemhitaji.\n6. Tumia njia ya mawasiliano inayoonyeshwa kwenye tangazo kuuliza maelezo au kupanga huduma.",
      en: "To find a service on Kentexa:\n1. Open Search (Soko).\n2. Choose Services or open the Services page.\n3. Select a service category or search by keyword.\n4. Compare the description, service area, displayed price or pricing type, and available reviews.\n5. Open the listing you are interested in.\n6. Use the contact option shown on that listing to ask questions or arrange the service.",
      fr: "Pour trouver un service sur Kentexa :\n1. Ouvrez Recherche (Soko).\n2. Choisissez Services ou ouvrez la page Services.\n3. Sélectionnez une catégorie ou recherchez par mot-clé.\n4. Comparez la description, la zone d’intervention, le prix ou son type, ainsi que les avis disponibles.\n5. Ouvrez l’annonce qui vous intéresse.\n6. Utilisez le moyen de contact affiché pour poser vos questions ou organiser le service.",
    },
    actionLabels: { sw: "Angalia Huduma", en: "Browse Services", fr: "Voir les services" },
    actionPage: 'Services',
  },
  {
    key: 'classifieds',
    keywords: ["tangazo la kawaida","matangazo kentexa","weka tangazo","post a classified","create a classified","browse classifieds","find classified","petites annonces","publier une annonce", "where can i find used items", "buy or sell second hand things", "i want to advertise an item", "list something i want to sell", "natafuta vitu vilivyotumika", "nataka kuweka tangazo la kuuza", "nawezaje kutangaza kitu", "où trouver des articles d'occasion"],
    answers: {
      sw: "Kutafuta au kuweka tangazo:\n1. Fungua Tafuta (Soko) au sehemu ya Matangazo.\n2. Tafuta kwa jina, maelezo au eneo; tumia kundi kuchuja matokeo.\n3. Fungua tangazo ili kusoma maelezo, hali ya bidhaa na mahali ilipo.\n4. Tumia kitufe cha mawasiliano kinachoonekana kuuliza muuzaji.\n5. Kuweka tangazo lako, bonyeza Weka Tangazo.\n6. Jaza kichwa, maelezo, kundi, bei na eneo; ongeza picha zinazohitajika.\n7. Kagua taarifa kisha wasilisha tangazo.",
      en: "To browse or publish a classified listing:\n1. Open Search (Soko) or the Classifieds section.\n2. Search by title, description, or location; use a category to narrow results.\n3. Open a listing to review its details, item condition, and location.\n4. Use the contact option shown to ask the advertiser.\n5. To publish your own listing, tap Create Listing.\n6. Enter the title, description, category, price, and location; add the required photos.\n7. Review the details and submit the listing.",
      fr: "Pour consulter ou publier une petite annonce :\n1. Ouvrez Recherche (Soko) ou la section Annonces.\n2. Recherchez par titre, description ou lieu ; utilisez une catégorie pour filtrer.\n3. Ouvrez une annonce pour vérifier les détails, l’état de l’article et son emplacement.\n4. Utilisez le moyen de contact affiché pour joindre l’annonceur.\n5. Pour publier votre annonce, touchez Créer une annonce.\n6. Saisissez le titre, la description, la catégorie, le prix et le lieu ; ajoutez les photos requises.\n7. Vérifiez les informations puis envoyez l’annonce.",
    },
    actionLabels: { sw: "Fungua Matangazo", en: "Open Classifieds", fr: "Ouvrir les annonces" },
    actionPage: 'ClassifiedsPublic',
  },
  {
    key: 'inbox_messages',
    keywords: ["tuma ujumbe","ujumbe kwa muuzaji","fungua inbox","send a message","message a seller","where are my messages","open inbox","envoyer un message","boite de reception", "how do i contact the seller", "how can i chat with a business", "where can i reply to a customer", "send the seller a private message", "namwandikiaje muuzaji", "nawezaje kuwasiliana na biashara", "ninaonaje meseji zangu", "comment contacter le vendeur"],
    answers: {
      sw: "Kutumia Inbox kutuma na kusoma ujumbe:\n1. Fungua Inbox kwenye menyu ya chini.\n2. Chagua mazungumzo yaliyopo au anza mazungumzo kutoka kwenye wasifu/tangazo la mtu au biashara.\n3. Soma ujumbe wa awali ili kuelewa mazungumzo.\n4. Andika ujumbe wako kwenye sehemu ya kuandika.\n5. Bonyeza Tuma.\n6. Rudi kwenye orodha ya mazungumzo kuona ujumbe mpya na majibu. Hakikisha umechagua wasifu/nafasi sahihi ikiwa una zaidi ya moja.",
      en: "To send and read messages in Inbox:\n1. Open Inbox from the bottom navigation.\n2. Select an existing conversation, or start one from a person's or business's profile or listing.\n3. Read the earlier messages for context.\n4. Type your message in the composer.\n5. Tap Send.\n6. Return to the conversation list to find new messages and replies. Check that you are using the intended profile or role if you have more than one.",
      fr: "Pour envoyer et lire des messages dans la boîte de réception :\n1. Ouvrez la boîte de réception dans la navigation inférieure.\n2. Choisissez une conversation existante ou démarrez-en une depuis le profil ou l’annonce d’une personne ou d’une entreprise.\n3. Lisez les messages précédents.\n4. Saisissez votre message.\n5. Touchez Envoyer.\n6. Revenez à la liste des conversations pour voir les nouveaux messages et les réponses. Vérifiez le profil ou le rôle actif si vous en avez plusieurs.",
    },
    actionLabels: { sw: "Fungua Inbox", en: "Open Inbox", fr: "Ouvrir la messagerie" },
    actionPage: 'SellerInbox',
  },
  {
    key: 'pos_record_sale',
    keywords: ["rekodi mauzo","tumia pos","kutumia pos","pos sale","record a sale","make a sale in pos","cashier pos","faire une vente pos","enregistrer une vente", "how do i use the cash register", "record a customer's payment", "make a sale using my phone", "how do i issue a receipt", "nawezaje kurekodi mauzo dukani", "namhudumiaje mteja kwa pos", "kutumia mashine ya mauzo", "comment encaisser une vente"],
    answers: {
      sw: "Kurekodi mauzo kwa POS:\n1. Fungua Kazi (Workspace) na uchague POS ya biashara yako.\n2. Hakikisha katalogi ya bidhaa na bei zimepakiwa.\n3. Tafuta bidhaa au chagua bidhaa kwenye orodha.\n4. Ongeza bidhaa kwenye kikapu cha mauzo na rekebisha idadi.\n5. Chagua mteja ikiwa inahitajika.\n6. Fungua sehemu ya malipo na chagua njia zinazoonyeshwa; unaweza kugawa malipo ikiwa chaguo hilo lipo.\n7. Thibitisha mauzo na toa risiti kwa njia zinazopatikana.\n8. Ikiwa POS iko offline, mauzo yanaweza kuhifadhiwa kwenye kifaa na kusawazishwa mtandao utakaporudi. Hakikisha usawazishaji umekamilika.",
      en: "To record a sale in POS:\n1. Open Workspace and choose your business POS.\n2. Make sure the product catalogue and prices have loaded.\n3. Search for a product or select it from the list.\n4. Add it to the sale cart and adjust the quantity.\n5. Select a customer if needed.\n6. Open payment and choose the methods shown; split payment is available where offered.\n7. Confirm the sale and issue the receipt using an available method.\n8. If POS is offline, the sale can be saved on the device and synced when the connection returns. Check that syncing has completed.",
      fr: "Pour enregistrer une vente dans le POS :\n1. Ouvrez Espace de travail et choisissez le POS de votre entreprise.\n2. Vérifiez que le catalogue et les prix sont chargés.\n3. Recherchez un produit ou sélectionnez-le dans la liste.\n4. Ajoutez-le au panier de vente et ajustez la quantité.\n5. Sélectionnez un client si nécessaire.\n6. Ouvrez le paiement et choisissez les moyens proposés ; le paiement fractionné est disponible lorsqu’il est proposé.\n7. Confirmez la vente et émettez le reçu par un moyen disponible.\n8. Si le POS est hors ligne, la vente peut être enregistrée sur l’appareil puis synchronisée au retour de la connexion. Vérifiez que la synchronisation est terminée.",
    },
    actionLabels: { sw: "Fungua Kazi", en: "Open Workspace", fr: "Ouvrir l’espace de travail" },
    actionPage: 'Workspace',
  },
  {
    key: 'notifications',
    keywords: ["arifa zangu","notifications","taarifa za akaunti","sioni arifa","notification settings","mes notifications","alertes", "why am i not receiving alerts", "where do i see updates", "turn notifications on", "manage my alerts", "mbona sipati taarifa", "arifa zangu ziko wapi", "nawezaje kuwasha notifications", "pourquoi je ne reçois pas les notifications"],
    answers: {
      sw: "Kuangalia arifa zako:\n1. Fungua Taarifa (Activity) kutoka kwenye menyu au wasifu.\n2. Soma arifa mpya na gusa arifa husika ili kufungua ukurasa unaohusiana ikiwa kiungo kipo.\n3. Angalia kama arifa inahusu oda, ujumbe, wafuasi au shughuli nyingine.\n4. Ikiwa unataka arifa za simu, fungua Wasifu → Mipangilio ya arifa na ruhusu arifa kwenye simu yako.\n5. Ikiwa bado hazifiki, hakikisha ruhusa za arifa za Kentexa zimeruhusiwa kwenye mipangilio ya simu.",
      en: "To check your notifications:\n1. Open Activity (Notifications) from the menu or profile.\n2. Read new alerts and tap one to open the related page when a link is available.\n3. Check whether it concerns an order, message, follower, or another account activity.\n4. For phone notifications, open Profile → Notification Settings and enable notifications on your device.\n5. If they still do not arrive, check that Kentexa is allowed to send notifications in your phone settings.",
      fr: "Pour consulter vos notifications :\n1. Ouvrez Activité (Notifications) depuis le menu ou le profil.\n2. Lisez les alertes et touchez-en une pour ouvrir la page correspondante lorsqu’un lien est disponible.\n3. Vérifiez si elle concerne une commande, un message, un abonné ou une autre activité.\n4. Pour recevoir des notifications sur votre téléphone, ouvrez Profil → Paramètres des notifications et activez-les sur votre appareil.\n5. Si elles n’arrivent toujours pas, vérifiez que Kentexa est autorisé à envoyer des notifications dans les réglages du téléphone.",
    },
    actionLabels: { sw: "Angalia Arifa", en: "View Notifications", fr: "Voir les notifications" },
    actionPage: 'Activity',
  },
  {
    key: 'live_discussions',
    keywords: ["jiunge live","mjadala wa moja kwa moja","live discussion","join a live discussion","find live discussions","participate live","discussion en direct","rejoindre un direct", "where can i talk with people live", "join a real time conversation", "is there a live talk happening", "participate in a discussion now", "naweza kujadili mada moja kwa moja wapi", "kuna mjadala gani sasa", "comment participer a une discussion en direct"],
    answers: {
      sw: "Kushiriki mjadala wa Live:\n1. Fungua Mwanzo (Home).\n2. Tafuta sehemu ya Live Discussions/Mijadala ya Moja kwa Moja.\n3. Chagua mjadala unaokuvutia ili kuona maelezo yake.\n4. Bonyeza kujiunga ikiwa mjadala bado uko wazi.\n5. Soma maelekezo ya chumba na utumie sehemu ya mazungumzo kushiriki kwa heshima.\n6. Mjadala unaweza kufungwa muda wake uliopangwa ukiisha; ukikosa kujiunga, tafuta mijadala mingine iliyo wazi.",
      en: "To join a Live Discussion:\n1. Open Home.\n2. Find the Live Discussions section.\n3. Select a discussion to read its details.\n4. Tap Join if it is still open.\n5. Read the room guidance and use the discussion area to participate respectfully.\n6. A discussion closes when its scheduled time ends. If it has ended, look for another open discussion.",
      fr: "Pour participer à une discussion en direct :\n1. Ouvrez Accueil.\n2. Repérez la section Discussions en direct.\n3. Sélectionnez une discussion pour lire ses détails.\n4. Touchez Rejoindre si elle est toujours ouverte.\n5. Lisez les consignes et participez avec respect dans l’espace de discussion.\n6. La discussion se ferme à la fin de la durée prévue. Si elle est terminée, recherchez-en une autre encore ouverte.",
    },
    actionLabels: { sw: "Fungua Mwanzo", en: "Open Home", fr: "Ouvrir l’accueil" },
    actionPage: 'Home',
  },
  {
    key: 'find_product',
    keywords: ['tafuta bidhaa', 'kutafuta bidhaa', 'search for a product', 'find a product', 'find products', 'look for a product', 'where can i find products', 'chercher un produit', 'rechercher un produit', 'trouver un produit', "where can i shop on kentexa", "show me things for sale", "i want to browse products", "help me find something to buy", "naweza kupata wapi bidhaa za kununua", "natafuta kitu cha kununua", "bidhaa zinapatikana wapi", "où faire des achats sur kentexa"],
    answers: {
      sw: 'Kutafuta bidhaa Kentexa:\n1. Fungua sehemu ya Tafuta (Soko).\n2. Andika jina la bidhaa unayotaka kwenye kisanduku cha utafutaji.\n3. Ikiwa matokeo ni mengi, chagua kichujio cha Bidhaa (Products).\n4. Angalia picha, jina na bei kwenye matokeo.\n5. Gusa bidhaa unayoipenda ili kufungua ukurasa wake.\n6. Soma maelezo, angalia upatikanaji na taarifa za muuzaji kabla ya kuendelea.',
      en: 'To find a product on Kentexa:\n1. Open Search (Soko).\n2. Type the product name in the search box.\n3. If there are many types of results, select the Products filter.\n4. Review the product photos, name, and displayed price.\n5. Tap the product you want to open its details.\n6. Read the description and check availability and seller information before buying.',
      fr: 'Pour trouver un produit sur Kentexa :\n1. Ouvrez Recherche (Soko).\n2. Saisissez le nom du produit dans la barre de recherche.\n3. Si plusieurs types de résultats apparaissent, choisissez le filtre Produits.\n4. Regardez les photos, le nom et le prix affiché.\n5. Touchez le produit pour ouvrir sa fiche.\n6. Lisez la description et vérifiez la disponibilité ainsi que les informations du vendeur avant l’achat.',
    },
    actionLabels: { sw: 'Fungua Tafuta', en: 'Open Search', fr: 'Ouvrir la recherche' },
    actionPage: 'Search',
  },
  {
    key: 'add_product_to_cart',
    keywords: ['weka kwenye kikapu', 'ongeza kwenye kikapu', 'kuweka bidhaa kwenye kikapu', 'add to cart', 'add product to cart', 'put in cart', 'add it to my cart', 'ajouter au panier', 'ajouter dans le panier', 'mettre au panier', "how do i save an item in my cart", "put this item in my basket", "i want to add this to basket", "nawekaje bidhaa kwenye kapu", "hifadhi bidhaa kwenye kikapu", "comment mettre cet article dans mon panier"],
    answers: {
      sw: 'Kuongeza bidhaa kwenye kikapu:\n1. Fungua ukurasa wa bidhaa unayotaka.\n2. Kagua bei, maelezo na kama bidhaa bado ipo.\n3. Chagua idadi kwa kutumia alama ya + au − ikiwa inaonekana.\n4. Bonyeza kitufe cha kikapu (Add to Cart).\n5. Ujumbe wa kuthibitisha kuongezwa utaonekana.\n6. Fungua Kikapu (Cart) kukagua bidhaa na idadi yake.\nKumbuka: bidhaa iliyoisha stoo haiwezi kuongezwa.',
      en: 'To add a product to your cart:\n1. Open the product page.\n2. Check its price, description, and availability.\n3. Choose the quantity using + or − if the controls are shown.\n4. Tap the cart button (Add to Cart).\n5. Kentexa displays a message confirming it was added.\n6. Open Cart to review the item and quantity.\nNote: a product that is out of stock cannot be added.',
      fr: 'Pour ajouter un produit au panier :\n1. Ouvrez la fiche du produit.\n2. Vérifiez le prix, la description et la disponibilité.\n3. Choisissez la quantité avec + ou − si ces boutons sont affichés.\n4. Touchez le bouton du panier (Add to Cart).\n5. Kentexa affiche un message de confirmation.\n6. Ouvrez le Panier pour vérifier le produit et la quantité.\nRemarque : un produit en rupture de stock ne peut pas être ajouté.',
    },
    actionLabels: { sw: 'Fungua Kikapu', en: 'Open Cart', fr: 'Ouvrir le panier' },
    actionPage: 'Cart',
  },
  {
    key: 'place_product_order',
    keywords: ['kuagiza bidhaa', 'nawezaje kuagiza', 'nataka kuagiza bidhaa', 'kununua bidhaa kentexa', 'jinsi ya kununua', 'order a product', 'order product', 'how do i order', 'how can i order', 'buy a product', 'buy products', 'purchase a product', 'place an order', 'product checkout', 'commander un produit', 'acheter un produit', 'comment acheter', 'passer une commande', "how can i purchase something here", "what is the buying process", "how do i complete my purchase", "how can i pay for an item", "nataka kufanya manunuzi", "nifanye nini baada ya kuchagua bidhaa", "naagizaje kitu hapa", "comment finaliser mon achat"],
    answers: {
      sw: 'Kuagiza bidhaa Kentexa:\n1. Fungua Tafuta (Soko) na utafute bidhaa kwa jina.\n2. Chagua bidhaa ili kufungua ukurasa wake.\n3. Kagua picha, maelezo, bei, idadi iliyopo na taarifa za muuzaji.\n4. Chagua idadi unayotaka.\n5. Bonyeza Agiza ili kwenda moja kwa moja kwenye Checkout, au bonyeza Add to Cart kisha ufungue Kikapu.\n6. Ukiwa Kikapuni, kagua bidhaa na idadi, kisha bonyeza Checkout.\n7. Chagua kama unaagiza kwa ajili yako au mtu mwingine. Ukiagiza kwa mtu mwingine, jaza jina la mpokeaji.\n8. Weka eneo/anwani ya kupokea na namba ya simu. Chagua eneo linalopendekezwa kwenye orodha ili mfumo utambue mahali.\n9. Chagua njia ya usafirishaji inayoonyeshwa kwa eneo lako; njia na gharama hutegemea upatikanaji.\n10. Chagua njia ya malipo inayoonyeshwa. Baadhi ya bidhaa zinaweza kuonyesha malipo ya mtandaoni, Lipa Namba au malipo wakati wa kupokea.\n11. Kagua taarifa zote na uthibitishe oda kwa kitufe kinachoonyeshwa. Fuata maelekezo ya malipo ikiwa yatahitajika.\n12. Baada ya oda kutengenezwa, fungua Oda Zangu (My Orders) kuona taarifa na hatua inayofuata.\n\nHuna akaunti? Unaweza kuendelea kwa kuweka jina na namba ya simu, kuthibitisha namba kwa SMS, kisha kurudi Checkout. Ikiwa namba tayari ina akaunti, utaombwa kuingia kwa nenosiri.',
      en: 'To order a product on Kentexa:\n1. Open Search (Soko) and search for the product by name.\n2. Select the product to open its details.\n3. Check the photos, description, price, available stock, and seller information.\n4. Choose the quantity you want.\n5. Tap Order to go straight to Checkout, or tap Add to Cart and then open Cart.\n6. In Cart, review the products and quantities, then tap Checkout.\n7. Choose whether the order is for you or someone else. If it is for someone else, enter the recipient’s name.\n8. Enter the delivery place/address and phone number. Select a suggested place so Kentexa can identify the location.\n9. Choose a delivery method shown for your area; available methods and fees depend on the location.\n10. Choose one of the payment methods displayed. Depending on the product, options may include online payment, Lipa Namba, or payment on delivery.\n11. Review the details and confirm using the button shown. Follow any payment instructions presented.\n12. Once the order has been created, open My Orders to see its details and next steps.\n\nNo account yet? You can continue by entering your name and phone number, verifying the SMS code, and returning to Checkout. If the phone number already has an account, you will be asked to sign in with its password.',
      fr: 'Pour commander un produit sur Kentexa :\n1. Ouvrez Recherche (Soko) et recherchez le produit par son nom.\n2. Sélectionnez le produit pour ouvrir sa fiche.\n3. Vérifiez les photos, la description, le prix, le stock disponible et les informations du vendeur.\n4. Choisissez la quantité souhaitée.\n5. Touchez Commander pour accéder directement au paiement, ou Ajouter au panier puis ouvrez le Panier.\n6. Dans le Panier, vérifiez les produits et les quantités, puis touchez Checkout.\n7. Indiquez si la commande est pour vous ou pour une autre personne. Dans ce dernier cas, saisissez le nom du destinataire.\n8. Saisissez le lieu/adresse de livraison et le numéro de téléphone. Choisissez un lieu proposé afin que Kentexa puisse identifier la destination.\n9. Choisissez un mode de livraison proposé pour votre zone ; les options et les frais dépendent de la disponibilité locale.\n10. Choisissez l’un des moyens de paiement affichés. Selon le produit, les options peuvent inclure le paiement en ligne, Lipa Namba ou le paiement à la livraison.\n11. Vérifiez les informations et confirmez avec le bouton affiché. Suivez les instructions de paiement si elles apparaissent.\n12. Une fois la commande créée, ouvrez Mes commandes (My Orders) pour consulter les détails et les étapes suivantes.\n\nVous n’avez pas encore de compte ? Vous pouvez continuer en saisissant votre nom et votre numéro de téléphone, puis en vérifiant le code reçu par SMS avant de revenir au paiement. Si ce numéro possède déjà un compte, vous devrez vous connecter avec son mot de passe.',
    },
    actionLabels: { sw: 'Tafuta Bidhaa', en: 'Find Products', fr: 'Trouver des produits' },
    actionPage: 'Search',
  },
  {
    key: 'track_product_order',
    keywords: ['oda yangu iko wapi', 'fuatilia oda', 'kuangalia oda yangu', 'order status', 'track my order', 'where is my order', 'check my order', 'my orders', 'suivre ma commande', 'où est ma commande', 'état de ma commande', "has my order been processed", "when will my order arrive", "check the progress of my purchase", "where can i see purchases", "nafuatiliaje nilichonunua", "bidhaa niliyoagiza imefikia wapi", "naangalia wapi oda nilizoweka", "quand ma commande arrivera-t-elle"],
    answers: {
      sw: 'Kuangalia oda ya bidhaa:\n1. Fungua sehemu ya Oda Zangu (My Orders).\n2. Tafuta oda unayotaka kwa kutumia namba au taarifa zinazoonekana kwenye orodha.\n3. Fungua oda hiyo ili kuona hali yake, malipo na taarifa za usafirishaji.\n4. Ikiwa kuna hatua ya malipo inayosubiri, fungua oda na ufuate chaguo la malipo linaloonyeshwa.\n5. Ikiwa oda haionekani, hakikisha umeingia kwenye akaunti iliyotumika kuagiza. Kwa oda ya mgeni, tumia akaunti iliyounganishwa na namba ya simu uliyothibitisha.',
      en: 'To check a product order:\n1. Open My Orders.\n2. Find the order using the order details shown in your list.\n3. Open it to review its status, payment, and delivery information.\n4. If payment is still pending, open the order and follow the payment option shown.\n5. If you cannot see the order, make sure you are signed in to the account used at checkout. For a guest checkout, use the account linked to the phone number you verified.',
      fr: 'Pour consulter une commande de produit :\n1. Ouvrez Mes commandes (My Orders).\n2. Repérez la commande dans la liste à l’aide des informations affichées.\n3. Ouvrez-la pour vérifier son statut, le paiement et la livraison.\n4. Si un paiement est en attente, ouvrez la commande et suivez l’option de paiement affichée.\n5. Si la commande n’apparaît pas, vérifiez que vous êtes connecté au compte utilisé lors du paiement. Pour une commande invitée, utilisez le compte associé au numéro de téléphone vérifié.',
    },
    actionLabels: { sw: 'Oda Zangu', en: 'My Orders', fr: 'Mes commandes' },
    actionPage: 'MyOrders',
  },
  {
    key: 'seller_registration',
    keywords: ['muuzaji', 'seller', 'sell on kentexa', 'start selling', 'open a shop', 'create a shop', 'kuuza bidhaa', 'kuuza kwenye kentexa', 'kuanza kuuza', 'fungua duka', 'seller account', 'vendeur', 'vendre sur kentexa', "how do i become a vendor", "i want to open an online business", "how can i start selling here", "register my business to sell", "nataka kufungua biashara kentexa", "naanzaje biashara yangu hapa", "nawezaje kuwa muuzaji", "comment ouvrir ma boutique"],
    answers: {
      sw: 'Kuomba kuwa muuzaji: fungua Wasifu → Fanya kazi na Kentexa → Muuzaji. Chagua Muuzaji Binafsi au Biashara, jaza jina na aina ya biashara, kisha wasilisha ombi. Kitambulisho kinahitajika. Duka huonekana kwa wateja baada ya kitambulisho kuthibitishwa na ombi kuidhinishwa. Kama hujatuma kitambulisho, tuma kwanza; unaweza kuendelea na ombi hata kama uthibitisho bado unasubiri. Biashara rasmi inahitaji nyaraka za TIN na BRELA; leseni ni hiari.',
      en: 'To apply as a seller, open Profile → Work with Kentexa → Seller. Choose Individual Seller or Business, enter the business name and type, then submit the application. Identity verification is required. Your shop becomes visible to customers after your ID is verified and the application is approved. If you have not submitted your ID, submit it first; you can continue while verification is pending. A formally registered business needs TIN and BRELA documents; a licence is optional.',
      fr: 'Pour demander le statut de vendeur, ouvrez Profil → Travailler avec Kentexa → Vendeur. Choisissez Vendeur individuel ou Entreprise, saisissez le nom et le type d’activité, puis envoyez la demande. Si vous n’avez pas encore envoyé votre pièce d’identité, envoyez-la d’abord ; vous pouvez poursuivre pendant la vérification. Une entreprise officiellement enregistrée doit fournir les documents TIN et BRELA ; la licence est facultative. La boutique devient visible après vérification de l’identité et approbation de la demande.',
    },
    actionLabel: 'Fungua Wasifu',
    actionLabels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
    actionPage: 'MyProfile',
  },
  {
    key: 'service_provider_registration',
    keywords: ['kutangaza huduma', 'tangaza huduma', 'service listing', 'list a service', 'service provider', 'service provider profile', 'mtoa huduma', 'publier un service', 'prestataire', "i want to offer my skills", "advertise my professional services", "register as a technician", "how can customers find my services", "nataka kutangaza kazi zangu", "nawezaje kuweka huduma zangu", "comment proposer mes services"],
    answers: {
      sw: 'Kutangaza huduma: fungua Wasifu → Fanya kazi na Kentexa → Mtoa huduma. Jaza kundi la huduma, kichwa cha tangazo, picha, maelezo na aina ya bei, kisha bonyeza Chapisha Tangazo. Picha ni lazima. Ikiwa kitambulisho kinasubiri, tangazo linaweza kuhifadhiwa lakini halitaonekana kwa wateja hadi kitambulisho kithibitishwe.',
      en: 'To publish a service, open Profile → Work with Kentexa → Service Provider. Add the service category, listing title, required photo, description, and pricing type, then select Publish Listing. If your identity check is still pending, the listing may be saved but will not be visible to customers until verification is complete.',
      fr: 'Pour publier un service, ouvrez Profil → Travailler avec Kentexa → Prestataire. Ajoutez la catégorie, le titre, la photo obligatoire, la description et le type de prix, puis choisissez Publier l’annonce. Si la vérification d’identité est en attente, l’annonce peut être enregistrée mais ne sera pas visible avant la validation.',
    },
    actionLabel: 'Fungua Wasifu',
    actionLabels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
    actionPage: 'MyProfile',
  },
  {
    key: 'send_parcel',
    keywords: ['tuma mzigo', 'kusafirisha mzigo', 'send a parcel', 'ship a parcel', 'send package', 'parcel delivery', 'envoyer un colis', 'expedier un colis', "i need to deliver a package to someone", "how can i ship something to another city", "book a parcel delivery", "send goods through kentexa", "nataka kusafirisha kifurushi", "namtumiaje mtu mzigo", "nawezaje kutuma kifurushi", "comment faire livrer un colis"],
    answers: {
      sw: 'Kutuma mzigo: kwenye Mwanzo bonyeza Tuma Mzigo. Eleza mzigo na uzito wake, weka sehemu ya kutoka na kwenda, chagua njia inayopatikana, kisha jaza jina na simu ya mpokeaji. Kagua taarifa na uthibitishe kifurushi. Utapewa namba ya mzigo (waybill); ihifadhi kwa ajili ya kufuatilia. Unaweza kupeleka mzigo ofisini mwenyewe au kuomba wakala aje kuuchukua ikiwa huduma hiyo inapatikana kwenye njia yako.',
      en: 'To send a parcel, select Send Parcel from Home. Describe the parcel and its approximate weight, enter the origin and destination, choose an available delivery option, and add the recipient’s name and phone number. Review and confirm the parcel. Kentexa gives you a waybill number—keep it to track the shipment. Depending on the route, you may drop it at an office or request an agent to collect it.',
      fr: 'Pour envoyer un colis, choisissez Envoyer un colis depuis l’accueil. Décrivez le colis et son poids approximatif, indiquez le départ et la destination, choisissez une option disponible, puis saisissez le nom et le téléphone du destinataire. Vérifiez et confirmez le colis. Un numéro de bordereau vous sera attribué ; conservez-le pour le suivi. Selon l’itinéraire, vous pouvez déposer le colis dans un bureau ou demander son enlèvement par un agent.',
    },
    actionLabel: 'Tuma Mzigo',
    actionLabels: { sw: 'Tuma Mzigo', en: 'Send a Parcel', fr: 'Envoyer un colis' },
    actionPage: 'SendShipment',
  },
  {
    key: 'track_parcel',
    keywords: ['fuatilia mzigo', 'mzigo wangu uko wapi', 'track parcel', 'track my parcel', 'track shipment', 'track my shipment', 'track package', 'where is my parcel', 'where is my package', 'suivre un colis', 'suivi colis', "where is the package i sent", "check shipment progress", "find my delivery status", "has my parcel reached its destination", "mzigo niliotuma umefika wapi", "naangaliaje safari ya mzigo", "namba ya mzigo inafuatiliwaje", "où est mon colis"],
    answers: {
      sw: 'Kufuatilia mzigo, fungua ukurasa wa kufuatilia wa Kentexa na uandike namba ya mzigo uliyopewa au uliyopokea kwa SMS. Unaweza kuandika namba ikiwa na nafasi au bila nafasi. Hali ya safari itaonekana kwenye ukurasa wa ufuatiliaji. Mpokeaji hahitaji akaunti ya Kentexa ili kufuatilia.',
      en: 'To track a parcel, open Kentexa’s tracking page and enter the waybill number you received or were sent by SMS. You can enter it with or without spaces. The shipment’s current progress will appear on the tracking page. The recipient does not need a Kentexa account to track it.',
      fr: 'Pour suivre un colis, ouvrez la page de suivi Kentexa et saisissez le numéro de bordereau reçu ou envoyé par SMS. Vous pouvez le saisir avec ou sans espaces. L’état actuel de l’envoi s’affichera. Le destinataire n’a pas besoin d’un compte Kentexa pour effectuer le suivi.',
    },
    actionLabel: 'Fuatilia Mzigo',
    actionLabels: { sw: 'Fuatilia Mzigo', en: 'Track Parcel', fr: 'Suivre le colis' },
    actionPage: 'TrackParcel',
  },
  {
    key: 'recipient_handover',
    keywords: ['kupokea mzigo', 'chukua mzigo', 'pickup parcel', 'receive parcel', 'collect parcel', 'recipient code', 'recevoir un colis', 'retirer un colis', "what do i need to collect my package", "how do i prove the parcel is mine", "when should i give the pickup code", "how do i receive a delivery safely", "nifanye nini nikifika kuchukua mzigo", "nimpe wakala code lini", "msimbo wa kupokea mzigo", "quel code donner pour retirer le colis"],
    answers: {
      sw: 'Unapokwenda kuchukua mzigo ofisini, subiri mhudumu akutumie SMS yenye namba ya tarakimu 6, kisha mpe namba hiyo ukiwa ofisini na mzigo mbele yako. Ikiwa wakala anakuletea mzigo moja kwa moja, mpe namba hiyo akiwa mbele yako na mzigo tayari. Usimpe mtu namba ya uthibitisho kabla ya kukabidhiwa mzigo.',
      en: 'When collecting a parcel at an office, wait for the staff member to send you an SMS with a six-digit code. Give them the code only when you are at the office and the parcel is present. If an agent delivers directly to you, share the code only when the agent is physically with you and the parcel is ready. Never share a handover code in advance.',
      fr: 'Pour retirer un colis dans un bureau, attendez que l’agent vous envoie par SMS un code à six chiffres. Communiquez-le uniquement lorsque vous êtes au bureau et que le colis est devant vous. En cas de livraison directe par un agent, donnez le code seulement lorsqu’il est présent avec le colis. Ne communiquez jamais le code à l’avance.',
    },
  },
  {
    key: 'agent_registration',
    keywords: ['kuwa wakala', 'jiunge kama wakala', 'agent registration', 'delivery agent', 'delivery driver', 'courier agent', 'devenir agent', 'agent de livraison', "i want to work as a delivery rider", "apply to deliver parcels", "become a courier on kentexa", "register as a delivery agent", "nataka kufanya kazi ya kusafirisha mizigo", "naanzaje kuwa delivery agent", "comment travailler comme livreur"],
    answers: {
      sw: 'Kuomba kuwa wakala: fungua Wasifu → Fanya kazi na Kentexa → Wakala. Chagua mji unaofanyia kazi, weka kituo chako, chagua chombo unachotumia na uzito unaoweza kubeba, kisha tuma ombi. Kitambulisho kinahitajika na ombi husubiri uthibitisho pamoja na idhini ya Kentexa. Baada ya kuidhinishwa, utaweza kufungua dashibodi ya wakala.',
      en: 'To apply as a delivery agent, open Profile → Work with Kentexa → Agent. Choose your operating city, set your work starting point, select your vehicle and carrying capacity, then submit. Identity verification and Kentexa approval are required. Once approved, you can open the agent dashboard.',
      fr: 'Pour devenir agent de livraison, ouvrez Profil → Travailler avec Kentexa → Agent. Choisissez votre ville d’activité, définissez votre point de départ, sélectionnez votre moyen de transport et sa capacité, puis envoyez la demande. La vérification d’identité et l’approbation de Kentexa sont requises. Après approbation, vous pourrez ouvrir le tableau de bord de l’agent.',
    },
    actionLabel: 'Fungua Wasifu',
    actionLabels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
    actionPage: 'MyProfile',
  },
  {
    key: 'office_registration',
    keywords: ['kuwa ofisi', 'super agent', 'fungua hub', 'parcel hub', 'office registration', 'hub registration', 'devenir super agent', 'ouvrir un bureau', "i want to open a parcel collection point", "become a kentexa pickup office", "register my shop as a parcel hub", "start a super agent location", "nataka kufungua kituo cha kupokea mizigo", "naanzaje kuwa super agent", "ouvrir un point relais"],
    answers: {
      sw: 'Kuomba kuwa Ofisi (Super Agent): fungua Wasifu → Fanya kazi na Kentexa → Ofisi (Super Agent). Jaza jina la biashara/hub, eneo na mahali halisi pa ofisi kwa GPS, kisha wasilisha ombi. Kitambulisho cha mwenye ofisi lazima kithibitishwe na Kentexa iidhinishe ofisi kabla haijaonekana kwa wateja au kupokea mizigo.',
      en: 'To apply as an Office (Super Agent), open Profile → Work with Kentexa → Office (Super Agent). Enter the business or hub name, location, and the office’s precise GPS position, then submit. The owner’s identity must be verified and Kentexa must approve the office before it appears to customers or can receive parcels.',
      fr: 'Pour demander le statut de Bureau (Super Agent), ouvrez Profil → Travailler avec Kentexa → Bureau (Super Agent). Saisissez le nom de l’entreprise ou du hub, son emplacement et sa position GPS exacte, puis envoyez la demande. L’identité du responsable doit être vérifiée et Kentexa doit approuver le bureau avant qu’il soit visible ou puisse recevoir des colis.',
    },
    actionLabel: 'Fungua Wasifu',
    actionLabels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
    actionPage: 'MyProfile',
  },
  {
    key: 'carrier_registration',
    keywords: ['msafirishaji', 'basi', 'transport company', 'carrier', 'bus cargo', 'van cargo', 'devenir transporteur', 'transporteur', "i own a bus and want to carry parcels", "register my transport company", "transport parcels between cities", "add my truck as a carrier", "nina basi nataka kusafirisha mizigo", "nawezaje kusajili kampuni ya usafirishaji", "declarer mon vehicule pour le transport"],
    answers: {
      sw: 'Msafirishaji ni mwenye basi, lori au van anayebeba mizigo kati ya miji. Kuomba: fungua Wasifu → Fanya kazi na Kentexa → Msafirishaji. Jaza aina ya usafiri, jina la biashara, namba ya gari, uwezo wa kubeba na njia kuu, kisha tuma ombi. Kitambulisho na idhini ya Kentexa vinahitajika. Bei za njia huwekwa baada ya kuidhinishwa.',
      en: 'A carrier is a bus, truck, or van operator transporting parcels between cities. To apply, open Profile → Work with Kentexa → Carrier. Enter the vehicle type, transport business name, registration number, carrying capacity, and main route, then submit. Identity verification and Kentexa approval are required. Route pricing is configured after approval.',
      fr: 'Un transporteur est un opérateur de bus, camion ou van qui transporte des colis entre les villes. Pour postuler, ouvrez Profil → Travailler avec Kentexa → Transporteur. Indiquez le type de véhicule, le nom de l’entreprise, l’immatriculation, la capacité et l’itinéraire principal, puis envoyez la demande. La vérification d’identité et l’approbation de Kentexa sont requises. Les tarifs des itinéraires sont configurés après approbation.',
    },
    actionLabel: 'Fungua Wasifu',
    actionLabels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
    actionPage: 'MyProfile',
  },
];

export const FALLBACK_SW =
  'Samahani, sijapata jibu sahihi lililothibitishwa kuhusu hilo bado. Unaweza kuniuliza kwa maneno mengine au uniambie unajaribu kufanya nini, nikuelekeze kwa usahihi. Kama ni suala la akaunti au muamala linalohitaji timu ya msaada, nitakuambia wazi.';
const FALLBACK_EN =
  'Sorry, I do not yet have a verified answer for that. Try rephrasing your question or tell me what you are trying to do so I can guide you accurately. If it requires the support team, I will say so clearly.';
const FALLBACK_FR =
  'Désolé, je n’ai pas encore de réponse vérifiée à ce sujet. Reformulez votre question ou dites-moi ce que vous essayez de faire afin que je puisse vous guider correctement. Si l’intervention de l’assistance est nécessaire, je vous le préciserai.';

export interface GuideRecommendationCard {
  id: number;
  type: 'product' | 'classified' | 'service';
  title: string;
  imageUrl: string | null;
  price: number | null;
  currency: string;
  sellerName: string | null;
  location: string | null;
  destination: string;
  why: string;
  facts: string[];
  viewLabel: string;
}

export interface GuideAnswer {
  answered: boolean;
  text: string;
  featureKeys: string[];
  recommendations?: GuideRecommendationCard[];
  actionLabel?: string;
  actionPage?: string;
}

const normalise = (s: string) => s.toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ').trim();

function detectLanguage(question: string): Language {
  const q = normalise(question);
  if (/\b(comment|bonjour|colis|vendre|boutique|je veux|mon compte|suivre|recevoir|retirer|envoyer|publier|prestataire|entreprise|devenir|ouvrir|transporteur|acheter|commande|panier|produit|payer|livraison|adresse|commander|rejoindre|communaute|annonce|messagerie|trouver|chercher|petites|boite|faire|enregistrer|direct)\b/.test(q)) return 'fr';
  if (/\b(i|my|me|the|a|an|to|for|with|on|in|how|what|where|when|can|do|does|is|are|need|want|looking|please|help|business|parcel|package|track|sell|seller|shop|customer|create|product|order|buy|purchase|cart|checkout|delivery|payment|shipping|community|classified|inbox|message|notification|live|discussion|service|post|share|someone|professional|technician|plumber|arrive)\b/.test(q)) return 'en';
  return 'sw';
}

/** Match the most specific verified support topic; do not guess when topics tie. */
export function answerFromKnowledge(
  question: string,
  features = KB_APPROVED_FEATURES,
  version = KB_VERSION,
): GuideAnswer {
  if (version < 1) return { answered: false, text: FALLBACK_SW, featureKeys: [] };
  const extendedAnswer = answerFromExtendedResources(question);
  if (extendedAnswer) return extendedAnswer;
  const commonQuestionAnswer = answerFromCommonQuestionResources(question);
  if (commonQuestionAnswer) return commonQuestionAnswer;
  const logisticsAnswer = answerFromLogisticsResources(question);
  if (logisticsAnswer) return logisticsAnswer;
  const q = normalise(question);
  const language = detectLanguage(question);
  if ((q.includes('huduma') && q.includes('biashara')) || (q.includes('services') && q.includes('business'))) {
    const fallback = language === 'en' ? FALLBACK_EN : language === 'fr' ? FALLBACK_FR : FALLBACK_SW;
    return { answered: false, text: fallback, featureKeys: [] };
  }
  const matches = KNOWLEDGE
    .map((entry) => ({ entry, score: entry.keywords.reduce((score, keyword) => score + (q.includes(normalise(keyword)) ? normalise(keyword).split(' ').length : 0), 0) }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score);
  if (matches.length > 0 && (matches.length === 1 || matches[0].score > matches[1].score)) {
    const entry = matches[0].entry;
    return {
      answered: true,
      text: entry.answers[language],
      featureKeys: [entry.key],
      ...(entry.actionLabel && entry.actionPage ? { actionLabel: entry.actionLabels?.[language] || entry.actionLabel, actionPage: entry.actionPage } : {}),
    };
  }

  const matchedFeatures = features.filter((feature) => feature.approvalStatus === 'approved'
    && feature.approvedClaims.length > 0
    && (FEATURE_KEYWORDS[feature.key] || []).some((keyword) => q.includes(normalise(keyword))));
  if (matchedFeatures.length === 1) {
    const feature = matchedFeatures[0];
    const featureActions: Record<string, { page: string; labels: Record<Language, string> }> = {
      storefront: { page: 'MyBusinesses', labels: { sw: 'Fungua biashara zangu', en: 'Open My Businesses', fr: 'Ouvrir mes entreprises' } },
      pos: { page: 'MyBusinesses', labels: { sw: 'Angalia biashara zangu', en: 'View My Businesses', fr: 'Voir mes entreprises' } },
      resale: { page: 'UzaTena', labels: { sw: 'Fungua Uza Tena', en: 'Open Uza Tena', fr: 'Ouvrir Uza Tena' } },
      service_provider: { page: 'Services', labels: { sw: 'Angalia huduma', en: 'Browse Services', fr: 'Voir les services' } },
      communities: { page: 'JumuiyaHome', labels: { sw: 'Gundua Jumuiya', en: 'Explore Communities', fr: 'Découvrir les communautés' } },
      alerts: { page: 'Activity', labels: { sw: 'Angalia arifa', en: 'View Notifications', fr: 'Voir les notifications' } },
    };
    const featureAction = featureActions[feature.key];
    const action = featureAction ? {
      actionLabel: featureAction.labels[language],
      actionPage: featureAction.page,
    } : undefined;
    return {
      answered: true,
      text: FEATURE_TRANSLATIONS[feature.key]?.[language] || feature.approvedClaims.join(' '),
      featureKeys: [feature.key],
      ...(action || {}),
    };
  }
  const fallback = language === 'en' ? FALLBACK_EN : language === 'fr' ? FALLBACK_FR : FALLBACK_SW;
  return { answered: false, text: fallback, featureKeys: [] };
}


/**
 * Candidate intents are derived from reviewed answer records, not generated by AI.
 * Only their labels/examples are sent for classification; answer content stays deterministic.
 */
const INTENT_GOALS: Record<string, string> = {
  publish_product: 'the seller wants to add or publish a product in their business shop',
  seller_manage_orders: 'the seller wants to view, prepare, update, or fulfil a customer order',
  resale_start: 'the member wants to resell another shop’s products and earn the difference',
  create_post: 'the member wants to publish a post or share something with the Kentexa community',
  communities_join_create: 'the member wants to discover, join, or create a community',
  find_service: 'the member wants to find a service provider or a professional',
  classifieds: 'the member wants to browse or create a general classified advertisement',
  inbox_messages: 'the member wants to send, find, or manage a conversation',
  pos_record_sale: 'the business user wants to record a sale or use the point of sale',
  notifications: 'the member wants to view or understand account notifications',
  live_discussions: 'the member wants to join or understand a live discussion',
  find_product: 'the buyer wants to discover a product that matches a need or budget',
  add_product_to_cart: 'the buyer wants to put a product into their shopping cart',
  place_product_order: 'the buyer wants to place an order and complete checkout',
  track_product_order: 'the buyer wants to find the status of an order they placed',
  seller_registration: 'the member wants to start selling through a Kentexa seller business profile',
  service_provider_registration: 'the member wants to advertise a service as a service provider',
  send_parcel: 'the sender wants to create a parcel shipment',
  track_parcel: 'the sender or receiver wants to check parcel progress using its waybill',
  recipient_handover: 'the receiver wants to collect a parcel and use the handover code safely',
  agent_registration: 'the member wants to apply to work as a parcel delivery agent',
  office_registration: 'the member wants to apply to operate a parcel office or Super Agent hub',
  carrier_registration: 'the transport operator wants to carry parcels between cities',
  platform_overview: 'the person is new and wants to understand what Kentexa is and what they can do here',
  account_access: 'the person wants to register, sign in, or recover access to their account',
  edit_profile: 'the person wants to update their profile name, photo, or personal information',
  social_engagement: 'the person wants to like, comment, reply, share, repost, or save a post',
  moments: 'the person wants to create, view, or share a Moment',
  follow_people: 'the person wants to follow or discover people and businesses',
  business_profile: 'the person wants to create or manage a business profile',
  payment_guidance: 'the buyer wants to understand or resolve a payment step for an order',
  privacy_safety: 'the person wants to protect an account, block or report someone, or understand privacy',
  contact_support: 'the person wants to contact Kentexa customer support',
  seller_verification: 'the seller wants to understand identity verification or why a shop is not visible',
  sender_create_parcel: 'the sender wants to create and prepare a parcel for delivery',
  sender_request_pickup: 'the sender wants an agent to collect a parcel from their location',
  receiver_track_parcel: 'the receiver wants to track an incoming parcel',
  receiver_collect_parcel: 'the receiver wants to collect a parcel from a Kentexa office',
  agent_workflow: 'an approved agent wants to understand parcel pickup and delivery work',
  office_workflow: 'an office or Super Agent wants to receive, hold, transfer, or hand over parcels',
  carrier_workflow: 'a bus, truck, or van operator wants to carry parcels between cities',
  buyer_message_seller: 'the buyer wants to contact a seller about a specific product before buying',
  buyer_write_product_review: 'the buyer wants to rate or review a product they have experienced',
  create_classified_listing: 'the member wants to advertise one item without opening a seller shop',
  search_classified_listings: 'the member wants to search or filter general classified advertisements',
};

/**
 * Candidates describe the user's goal, not just words to match. Examples are
 * varied utterances to help the semantic classifier distinguish similar tasks.
 */
export function getGuideIntentCandidates(): Array<{ key: string; intent: string; examples: string[] }> {
  return [
    ...KNOWLEDGE.map((entry) => ({
      key: entry.key,
      intent: INTENT_GOALS[entry.key] || entry.key.replace(/_/g, ' '),
      examples: entry.keywords.slice(0, 10),
    })),
    ...getExtendedResourceIntents().map((item) => ({
      ...item, intent: INTENT_GOALS[item.key] || item.key.replace(/_/g, ' '),
    })),
    ...getCommonQuestionIntents().map((item) => ({
      ...item, intent: INTENT_GOALS[item.key] || item.key.replace(/_/g, ' '),
    })),
    ...getLogisticsResourceIntents().map((item) => ({
      ...item, intent: INTENT_GOALS[item.key] || item.key.replace(/_/g, ' '),
    })),
  ];
}

/** Return the reviewed answer for a classified intent without generating new factual content. */
export function answerFromKnowledgeIntent(question: string, intentKey: string): GuideAnswer | null {
  const entry = KNOWLEDGE.find((item) => item.key === intentKey);
  if (entry) {
    const language = detectLanguage(question);
    return {
      answered: true,
      text: entry.answers[language],
      featureKeys: [entry.key],
      ...(entry.actionLabel && entry.actionPage ? {
        actionLabel: entry.actionLabels?.[language] || entry.actionLabel,
        actionPage: entry.actionPage,
      } : {}),
    };
  }
  return answerFromExtendedResourceIntent(question, intentKey)
    ?? answerFromCommonQuestionIntent(question, intentKey)
    ?? answerFromLogisticsResourceIntent(question, intentKey);
}
