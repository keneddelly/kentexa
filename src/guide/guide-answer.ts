import { KB_APPROVED_FEATURES, KB_VERSION } from '../growth/knowledge/kentexa-features';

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
    key: 'browse_products',
    keywords: ['find a product', 'search for a product', 'browse products', 'look for a product', 'buy a product', 'nunua bidhaa', 'tafuta bidhaa', 'natafuta bidhaa', 'bidhaa kwenye kentexa', 'chercher un produit', 'acheter un produit'],
    answers: {
      sw: 'Kutafuta bidhaa: fungua Tafuta kwenye Kentexa, andika jina la bidhaa unayotaka (mfano simu, viatu au TV), kisha fungua bidhaa inayokuvutia. Unaweza pia kutumia makundi na vichujio vya bei au eneo vinavyoonekana kwenye matokeo. Fungua ukurasa wa bidhaa ili kuona picha, bei, maelezo, taarifa za muuzaji na upatikanaji kabla ya kuamua kununua.',
      en: 'To find a product, open Search on Kentexa and type what you want, such as a phone, shoes, or a TV. You can also browse categories and use available filters such as price or location. Open a product to review its photos, price, description, seller information, and availability before deciding to buy.',
      fr: 'Pour trouver un produit, ouvrez Recherche sur Kentexa et saisissez ce que vous cherchez, par exemple un téléphone, des chaussures ou un téléviseur. Vous pouvez aussi parcourir les catégories et utiliser les filtres disponibles, comme le prix ou la localisation. Ouvrez une fiche produit pour vérifier les photos, le prix, la description, le vendeur et la disponibilité avant d’acheter.',
    },
    actionLabels: { sw: 'Tafuta bidhaa', en: 'Search Products', fr: 'Rechercher des produits' },
    actionLabel: 'Tafuta bidhaa',
    actionPage: 'Search',
  },
  {
    key: 'product_details',
    keywords: ['product details', 'product information', 'check product price', 'seller information', 'maelezo ya bidhaa', 'bei ya bidhaa', 'muuzaji wa bidhaa', 'angalia bidhaa', 'details du produit', 'prix du produit', 'informations produit'],
    answers: {
      sw: 'Ukifungua bidhaa, soma bei na maelezo yake, angalia picha zote, chaguo za bidhaa kama zipo, kiasi kilichobaki na taarifa za duka/muuzaji. Ikiwa kuna jambo halijaeleweka, unaweza kutumia kitufe cha ujumbe kuwasiliana na muuzaji kabla ya kuagiza. Usilipe nje ya njia iliyoelekezwa kwenye checkout ya Kentexa bila kuthibitisha kwanza.',
      en: 'On a product page, review the price and description, view the photos, check any available product options and stock, and review the shop or seller details. If something is unclear, use the message option to contact the seller before ordering. Do not pay outside the payment instructions shown in Kentexa checkout without verifying first.',
      fr: 'Sur la fiche produit, vérifiez le prix et la description, consultez les photos, les options disponibles et le stock, puis examinez les informations du vendeur. Si un point n’est pas clair, utilisez l’option de message pour contacter le vendeur avant de commander. Ne payez pas en dehors des instructions affichées dans le paiement Kentexa sans vérification préalable.',
    },
    actionLabels: { sw: 'Tafuta bidhaa', en: 'Find Products', fr: 'Trouver des produits' },
    actionLabel: 'Tafuta bidhaa',
    actionPage: 'Search',
  },
  {
    key: 'add_to_cart',
    keywords: ['add to cart', 'put in cart', 'add product to cart', 'shopping cart', 'ongeza kwenye kapu', 'weka kwenye kapu', 'kapu la bidhaa', 'ongeza bidhaa', 'ajiri bidhaa', 'ajouter au panier', 'mettre au panier', 'panier'],
    answers: {
      sw: 'Kuweka bidhaa kwenye kapu: fungua ukurasa wa bidhaa, chagua idadi unayotaka kwa kutumia alama za kuongeza/kupunguza, kisha bonyeza kitufe cha kuongeza kwenye kapu. Bidhaa itahifadhiwa kwenye kapu lako ili uendelee kuchagua bidhaa nyingine. Unaweza kufungua Kapu wakati wowote kukagua bidhaa, kubadilisha idadi au kuondoa bidhaa. Bidhaa iliyokwisha stock haiwezi kuongezwa.',
      en: 'To add an item to your cart, open its product page, choose the quantity using the plus/minus controls, then tap Add to Cart. The item stays in your cart while you continue browsing. Open Cart whenever you want to review items, change quantities, or remove something. A sold-out product cannot be added.',
      fr: 'Pour ajouter un article au panier, ouvrez sa fiche, choisissez la quantité avec les boutons plus/moins, puis appuyez sur Ajouter au panier. L’article reste dans votre panier pendant que vous continuez vos recherches. Ouvrez le panier pour vérifier les articles, modifier les quantités ou en supprimer. Un produit épuisé ne peut pas être ajouté.',
    },
    actionLabels: { sw: 'Fungua kapu', en: 'Open Cart', fr: 'Ouvrir le panier' },
    actionLabel: 'Fungua kapu',
    actionPage: 'Cart',
  },
  {
    key: 'place_product_order',
    keywords: ['how to order a product', 'how do i order', 'place an order', 'order this product', 'buy now', 'purchase a product', 'nawezaje kuagiza bidhaa', 'nataka kuagiza bidhaa', 'kuagiza bidhaa', 'nunua hii bidhaa', 'namna ya kununua', 'agiza bidhaa', 'commander un produit', 'passer une commande', 'comment acheter'],
    answers: {
      sw: 'Kuagiza bidhaa Kentexa: 1) Tafuta bidhaa na fungua ukurasa wake. 2) Kagua bei, maelezo, picha, stock na muuzaji. 3) Chagua idadi unayotaka. 4) Bonyeza Agiza au ongeza kwenye kapu kisha fungua Kapu na uendelee Checkout. 5) Kwenye checkout, weka jina la mpokeaji (ikiwa ni mtu mwingine), namba ya simu na eneo sahihi la kupokea bidhaa; chagua njia ya delivery inayoonyeshwa. 6) Kagua jumla na njia za malipo zinazopatikana kisha thibitisha hatua za checkout. Ikiwa hujaingia, Kentexa inaweza kukuomba jina na simu na kuthibitisha simu kwa SMS; bidhaa zako za kapu hubaki wakati unaingia. Baada ya oda kuundwa, angalia My Orders kwa taarifa zake. Gharama na njia zinazopatikana hutegemea bidhaa, muuzaji na eneo.',
      en: 'To order a product on Kentexa: 1) Search for the product and open its page. 2) Check the price, description, photos, stock, and seller. 3) Choose the quantity. 4) Tap Order Now, or add it to your cart, open Cart, and continue to Checkout. 5) At checkout, enter the recipient name if ordering for someone else, your phone number, and the correct delivery location; choose one of the delivery methods shown. 6) Review the total and the payment methods available, then complete the checkout steps. If you are not signed in, Kentexa may ask for your name and phone number and verify the phone by SMS; your cart is kept while you sign in. After the order is created, open My Orders to view it. Available delivery and payment options depend on the product, seller, and location.',
      fr: 'Pour commander un produit sur Kentexa : 1) Recherchez le produit et ouvrez sa fiche. 2) Vérifiez le prix, la description, les photos, le stock et le vendeur. 3) Choisissez la quantité. 4) Appuyez sur Commander, ou ajoutez l’article au panier, ouvrez le panier et passez au paiement. 5) À l’étape de paiement, indiquez le nom du destinataire si vous commandez pour quelqu’un d’autre, votre téléphone et l’adresse de livraison exacte ; choisissez l’une des méthodes proposées. 6) Vérifiez le total et les moyens de paiement disponibles, puis terminez les étapes de paiement. Si vous n’êtes pas connecté, Kentexa peut demander votre nom et votre téléphone et vérifier le numéro par SMS ; votre panier est conservé pendant la connexion. Une fois la commande créée, ouvrez Mes commandes pour la consulter. Les options de livraison et de paiement dépendent du produit, du vendeur et de votre emplacement.',
    },
    actionLabels: { sw: 'Anza kutafuta bidhaa', en: 'Start Shopping', fr: 'Commencer les achats' },
    actionLabel: 'Anza kutafuta bidhaa',
    actionPage: 'Search',
  },
  {
    key: 'checkout_delivery',
    keywords: ['checkout delivery', 'delivery address', 'where do i enter address', 'delivery location', 'weka anwani ya delivery', 'eneo la kupokea bidhaa', 'gharama ya delivery', 'usafirishaji wa bidhaa', 'adresse de livraison', 'lieu de livraison', 'frais de livraison'],
    answers: {
      sw: 'Kwenye Checkout, weka namba ya simu inayopatikana na chagua eneo halisi la kupokea bidhaa kwa kutumia sehemu ya eneo inayotolewa. Mfumo utaonyesha njia za delivery zinazopatikana kulingana na bidhaa na eneo lako; chagua mojawapo ya zinazoonekana. Kagua gharama na jumla kabla ya kuthibitisha. Usidhani delivery ni bure—fuata bei inayoonyeshwa kwenye checkout.',
      en: 'At Checkout, enter a reachable phone number and select the exact delivery area using the location picker. Kentexa shows delivery methods available for the products and your location; choose one of the options displayed. Review the delivery cost and total before confirming. Do not assume delivery is free—use the amount shown at checkout.',
      fr: 'À l’étape de paiement, saisissez un numéro de téléphone joignable et sélectionnez l’emplacement exact avec le sélecteur de lieu. Kentexa affiche les méthodes de livraison disponibles selon les produits et votre emplacement ; choisissez l’une des options proposées. Vérifiez les frais de livraison et le total avant de confirmer. Ne supposez pas que la livraison est gratuite : fiez-vous au montant affiché.',
    },
    actionLabels: { sw: 'Endelea Checkout', en: 'Go to Checkout', fr: 'Passer au paiement' },
    actionLabel: 'Endelea Checkout',
    actionPage: 'Checkout',
  },
  {
    key: 'checkout_payment',
    keywords: ['how to pay for order', 'how do i pay', 'pay for my order', 'payment for order', 'payment methods', 'pay for product', 'lipa vipi', 'namna ya kulipa', 'malipo ya oda', 'lipa namba', 'cash on delivery', 'kulipa bidhaa', 'moyen de paiement', 'comment payer', 'paiement commande'],
    answers: {
      sw: 'Njia za malipo huonyeshwa kwenye Checkout kulingana na bidhaa, muuzaji, eneo na mipangilio ya malipo ya Kentexa. Chagua tu njia inayoonekana na inayokubalika kwa bidhaa zote kwenye kapu. Ikiwa Lipa Namba inapatikana, fuata maelekezo ya checkout na pakia uthibitisho wa malipo unaotakiwa kwa kila muuzaji. Ikiwa COD inaonekana, soma kiasi cha kulipa mapema na salio litakalobaki. Usitume pesa kwa namba uliyopewa kwenye chat bila kuthibitisha kuwa ndiyo iliyoonyeshwa kwenye checkout.',
      en: 'Payment methods appear at Checkout according to the products, sellers, your location, and Kentexa’s active payment settings. Choose only an option shown as available for the items in your cart. If Lipa Namba is offered, follow the checkout instructions and upload the required payment proof for each seller. If Cash on Delivery (COD) is offered, review any upfront amount and the remaining balance. Do not send money to a number shared in chat unless it matches the payment details shown at checkout.',
      fr: 'Les moyens de paiement affichés dépendent des produits, des vendeurs, de votre emplacement et des paramètres de paiement actifs sur Kentexa. Choisissez uniquement une option proposée pour les articles de votre panier. Si Lipa Namba est disponible, suivez les instructions et téléversez la preuve de paiement demandée pour chaque vendeur. Si le paiement à la livraison (COD) est proposé, vérifiez tout montant à payer à l’avance et le solde restant. N’envoyez pas d’argent à un numéro reçu dans le chat s’il ne correspond pas aux coordonnées affichées au paiement.',
    },
    actionLabels: { sw: 'Fungua Checkout', en: 'Open Checkout', fr: 'Ouvrir le paiement' },
    actionLabel: 'Fungua Checkout',
    actionPage: 'Checkout',
  },
  {
    key: 'view_orders',
    keywords: ['my orders', 'order status', 'where is my order', 'check my order', 'oda zangu', 'agizo langu liko wapi', 'hali ya oda', 'fuatilia oda', 'angalia oda', 'mes commandes', 'statut de commande', 'où est ma commande'],
    answers: {
      sw: 'Kuangalia oda zako, fungua Wasifu au menyu ya akaunti kisha chagua My Orders (Oda Zangu). Hapo unaweza kuona oda ulizoweka na kufungua oda husika kwa maelezo yake. Ikiwa huioni oda, hakikisha umeingia kwa akaunti/namba ileile uliyotumia wakati wa kuagiza. Kwa tatizo la malipo au oda isiyoonekana, wasiliana na muuzaji kupitia Inbox au timu ya msaada wa Kentexa.',
      en: 'To view your orders, open your Profile or account menu and select My Orders. You can see the orders you placed and open an order for its details. If an order is missing, make sure you are signed in with the same account or phone number used at checkout. For a payment issue or an order that still does not appear, contact the seller through Inbox or Kentexa support.',
      fr: 'Pour consulter vos commandes, ouvrez votre profil ou le menu du compte, puis choisissez Mes commandes. Vous pouvez voir les commandes passées et ouvrir chacune pour ses détails. Si une commande manque, vérifiez que vous êtes connecté avec le même compte ou numéro utilisé au paiement. En cas de problème de paiement ou de commande introuvable, contactez le vendeur via la messagerie ou l’assistance Kentexa.',
    },
    actionLabels: { sw: 'Oda Zangu', en: 'My Orders', fr: 'Mes commandes' },
    actionLabel: 'Oda Zangu',
    actionPage: 'MyOrders',
  },
  {
    key: 'seller_registration',
    keywords: ['muuzaji', 'seller', 'sell on kentexa', 'start selling', 'open a shop', 'create a shop', 'kuuza bidhaa', 'kuuza kwenye kentexa', 'kuanza kuuza', 'fungua duka', 'seller account', 'vendeur', 'vendre sur kentexa'],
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
    keywords: ['kutangaza huduma', 'tangaza huduma', 'service listing', 'list a service', 'service provider', 'service provider profile', 'mtoa huduma', 'publier un service', 'prestataire'],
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
    keywords: ['tuma mzigo', 'kusafirisha mzigo', 'send a parcel', 'ship a parcel', 'send package', 'parcel delivery', 'envoyer un colis', 'expedier un colis'],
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
    keywords: ['fuatilia mzigo', 'mzigo wangu uko wapi', 'track parcel', 'track my parcel', 'track shipment', 'track my shipment', 'track package', 'where is my parcel', 'where is my package', 'suivre un colis', 'suivi colis'],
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
    keywords: ['kupokea mzigo', 'chukua mzigo', 'pickup parcel', 'receive parcel', 'collect parcel', 'recipient code', 'recevoir un colis', 'retirer un colis'],
    answers: {
      sw: 'Unapokwenda kuchukua mzigo ofisini, subiri mhudumu akutumie SMS yenye namba ya tarakimu 6, kisha mpe namba hiyo ukiwa ofisini na mzigo mbele yako. Ikiwa wakala anakuletea mzigo moja kwa moja, mpe namba hiyo akiwa mbele yako na mzigo tayari. Usimpe mtu namba ya uthibitisho kabla ya kukabidhiwa mzigo.',
      en: 'When collecting a parcel at an office, wait for the staff member to send you an SMS with a six-digit code. Give them the code only when you are at the office and the parcel is present. If an agent delivers directly to you, share the code only when the agent is physically with you and the parcel is ready. Never share a handover code in advance.',
      fr: 'Pour retirer un colis dans un bureau, attendez que l’agent vous envoie par SMS un code à six chiffres. Communiquez-le uniquement lorsque vous êtes au bureau et que le colis est devant vous. En cas de livraison directe par un agent, donnez le code seulement lorsqu’il est présent avec le colis. Ne communiquez jamais le code à l’avance.',
    },
  },
  {
    key: 'agent_registration',
    keywords: ['kuwa wakala', 'jiunge kama wakala', 'agent registration', 'delivery agent', 'delivery driver', 'courier agent', 'devenir agent', 'agent de livraison'],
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
    keywords: ['kuwa ofisi', 'super agent', 'fungua hub', 'parcel hub', 'office registration', 'hub registration', 'devenir super agent', 'ouvrir un bureau'],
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
    keywords: ['msafirishaji', 'basi', 'transport company', 'carrier', 'bus cargo', 'van cargo', 'devenir transporteur', 'transporteur'],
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

export interface GuideAnswer {
  answered: boolean;
  text: string;
  featureKeys: string[];
  actionLabel?: string;
  actionPage?: string;
}

const normalise = (s: string) => s.toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ').trim();

function detectLanguage(question: string): Language {
  const q = normalise(question);
  if (/\b(comment|bonjour|colis|vendre|boutique|je veux|mon compte|suivre|recevoir|retirer|envoyer|publier|prestataire|entreprise|devenir|ouvrir|transporteur)\b/.test(q)) return 'fr';
  if (/\b(how|what|where|why|please|help|business|parcel|track|sell|create|my account|can i)\b/.test(q)) return 'en';
  return 'sw';
}

/** Match the most specific verified support topic; do not guess when topics tie. */
export function answerFromKnowledge(
  question: string,
  features = KB_APPROVED_FEATURES,
  version = KB_VERSION,
): GuideAnswer {
  if (version < 1) return { answered: false, text: FALLBACK_SW, featureKeys: [] };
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
