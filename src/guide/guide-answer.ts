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
    key: 'find_product',
    keywords: ['tafuta bidhaa', 'kutafuta bidhaa', 'search for a product', 'find a product', 'find products', 'look for a product', 'where can i find products', 'chercher un produit', 'rechercher un produit', 'trouver un produit'],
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
    keywords: ['weka kwenye kikapu', 'ongeza kwenye kikapu', 'kuweka bidhaa kwenye kikapu', 'add to cart', 'add product to cart', 'put in cart', 'add it to my cart', 'ajouter au panier', 'ajouter dans le panier', 'mettre au panier'],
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
    keywords: ['kuagiza bidhaa', 'nawezaje kuagiza', 'nataka kuagiza bidhaa', 'kununua bidhaa kentexa', 'jinsi ya kununua', 'order a product', 'order product', 'how do i order', 'how can i order', 'buy a product', 'buy products', 'purchase a product', 'place an order', 'product checkout', 'commander un produit', 'acheter un produit', 'comment acheter', 'passer une commande'],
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
    keywords: ['oda yangu iko wapi', 'fuatilia oda', 'kuangalia oda yangu', 'order status', 'track my order', 'where is my order', 'check my order', 'my orders', 'suivre ma commande', 'où est ma commande', 'état de ma commande'],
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
  if (/\b(comment|bonjour|colis|vendre|boutique|je veux|mon compte|suivre|recevoir|retirer|envoyer|publier|prestataire|entreprise|devenir|ouvrir|transporteur|acheter|commande|panier|produit|payer|livraison|adresse|commander)\b/.test(q)) return 'fr';
  if (/\b(how|what|where|why|please|help|business|parcel|track|sell|create|my account|can i|product|order|buy|cart|checkout|delivery|payment|shipping)\b/.test(q)) return 'en';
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
