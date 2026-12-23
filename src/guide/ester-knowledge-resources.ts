import type { GuideAnswer } from './guide-answer';

type Language = 'sw' | 'en' | 'fr';
type Resource = {
  key: string;
  phrases: string[];
  answers: Record<Language, string>;
  actionPage?: string;
  labels?: Record<Language, string>;
};

const RESOURCES: Resource[] = [
  {
    key: 'platform_overview',
    phrases: [
      'what is kentexa', 'what can i do on kentexa', 'tell me about kentexa',
      'how does kentexa work', 'kentexa ni nini', 'naweza kufanya nini kentexa',
      'kentexa inafanya kazi vipi', 'nieleze kuhusu kentexa',
      'qu est ce que kentexa', 'que puis je faire sur kentexa',
    ],
    answers: {
      sw: 'Kentexa ni mtandao wa kijamii na biashara unaounganisha watu, biashara, bidhaa, huduma na jumuiya. Unaweza kushiriki post na mijadala, kufuatilia watu au biashara, kugundua bidhaa na huduma, kuwasiliana na wauzaji na kutumia zana za biashara kulingana na nafasi ya akaunti yako.',
      en: 'Kentexa is a social commerce network connecting people, businesses, products, services, and communities. You can share posts and discussions, follow people or businesses, discover products and services, contact sellers, and use business tools available to your account.',
      fr: 'Kentexa est un réseau social et commercial qui relie les personnes, les entreprises, les produits, les services et les communautés. Vous pouvez publier et discuter, suivre des personnes ou des entreprises, découvrir des produits et services, contacter des vendeurs et utiliser les outils professionnels disponibles pour votre compte.',
    },
  },
  {
    key: 'kentexa_learning_tour',
    phrases: [
      'teach me kentexa', 'show me all kentexa features', 'explain kentexa features',
      'give me a tour of kentexa', 'how can i use kentexa', 'what are all the sections on kentexa',
      'niefundishe kutumia kentexa', 'nielekeze kentexa', 'nataka kujifunza kentexa',
      'nieleze huduma zote za kentexa', 'kentexa ina vipengele gani', 'nawezaje kutumia kentexa',
      'expliquez moi kentexa', 'apprenez moi a utiliser kentexa',
    ],
    answers: {
      sw: 'Karibu! Kentexa inaunganisha matumizi ya kijamii na biashara. Huu ni muhtasari wa maeneo makuu:\n\n1. **Wasifu na biashara:** tengeneza wasifu wako, ongeza biashara na jaza taarifa zinazosaidia watu kukutambua.\n2. **Soko na bidhaa:** tafuta bidhaa, linganisha maelezo na wauzaji, weka bidhaa kwenye kikapu na agiza.\n3. **Duka la muuzaji:** ukiwa na nafasi ya muuzaji iliyoidhinishwa, unaweza kuweka bidhaa, kusimamia oda na kutumia zana za biashara zinazopatikana.\n4. **Matangazo na Uza Tena:** tafuta au chapisha matangazo; kupitia Uza Tena unaweza kushiriki bidhaa za maduka yanayoshiriki na kufuatilia faida zako.\n5. **Huduma:** tafuta mafundi na watoa huduma kwa kundi na eneo, au omba nafasi ya mtoa huduma ili kuonyesha huduma zako.\n6. **Mwanzo na Moments:** chapisha na fuatilia maudhui, picha na video fupi; wasiliana na machapisho ya wengine.\n7. **Jumuiya na Live:** jiunge na jumuiya za mada unazopenda, anzisha jumuiya inapopatikana, na shiriki mijadala ya moja kwa moja.\n8. **Series na makala:** gundua maudhui ya kusoma na mfululizo wa vipindi vinavyochapishwa kwenye Kentexa.\n9. **Inbox na arifa:** fuatilia mazungumzo na taarifa kuhusu shughuli za akaunti yako.\n10. **POS na usafirishaji:** biashara zinazostahili zinaweza kurekodi mauzo na risiti; watumiaji wanaweza kutuma na kufuatilia mizigo, huku mawakala, ofisi na wasafirishaji wakitumia nafasi zao zilizoidhinishwa.\n\nSi kila zana huonekana kwa kila akaunti; baadhi zinahitaji nafasi, uthibitisho au idhini. Niambie unataka kufanya nini, nami nitakuongoza hatua kwa hatua.',
      en: 'Welcome! Kentexa brings social activity and commerce together. Here is a tour of its main areas:\n\n1. **Profile and businesses:** set up your profile, add a business, and provide details that help people recognise it.\n2. **Marketplace and products:** find products, compare listings and sellers, add items to your cart, and place orders.\n3. **Seller shop:** with an approved seller role, you can publish products, manage orders, and use the business tools available to your account.\n4. **Classifieds and Uza Tena:** browse or publish classified listings; through Uza Tena, share products from participating shops and track your profits.\n5. **Services:** find professionals by category and service area, or apply for a service-provider role to present your services.\n6. **Home and Moments:** publish and follow content, photos, and short videos, and interact with other posts.\n7. **Communities and Live:** join communities around topics you care about, create a community where available, and take part in live discussions.\n8. **Series and articles:** discover reading content and episode-based series published on Kentexa.\n9. **Inbox and notifications:** manage conversations and stay informed about activity on your account.\n10. **POS and logistics:** eligible businesses can record sales and issue receipts; users can send and track parcels, while approved agents, offices, and carriers use their respective workspaces.\n\nNot every tool is available to every account; some require a role, verification, or approval. Tell me what you want to accomplish and I will guide you step by step.',
      fr: 'Bienvenue ! Kentexa réunit les échanges sociaux et le commerce. Voici un aperçu de ses principaux espaces :\n\n1. **Profil et entreprises :** configurez votre profil, ajoutez une entreprise et renseignez ses informations.\n2. **Marketplace et produits :** recherchez des produits, comparez les annonces et les vendeurs, ajoutez des articles au panier et passez commande.\n3. **Boutique vendeur :** avec un rôle vendeur approuvé, vous pouvez publier des produits, gérer les commandes et utiliser les outils professionnels disponibles.\n4. **Petites annonces et Uza Tena :** consultez ou publiez des annonces ; avec Uza Tena, partagez les produits des boutiques participantes et suivez vos bénéfices.\n5. **Services :** trouvez des professionnels par catégorie et zone, ou demandez le rôle de prestataire pour présenter vos services.\n6. **Accueil et Moments :** publiez et consultez des contenus, photos et courtes vidéos, puis interagissez avec les publications.\n7. **Communautés et Live :** rejoignez des communautés par centres d’intérêt et participez aux discussions en direct.\n8. **Séries et articles :** découvrez des contenus de lecture et des séries à épisodes publiées sur Kentexa.\n9. **Messagerie et notifications :** gérez vos conversations et suivez l’activité de votre compte.\n10. **POS et logistique :** les entreprises éligibles peuvent enregistrer les ventes et émettre des reçus ; les utilisateurs peuvent envoyer et suivre des colis, tandis que les agents, bureaux et transporteurs approuvés utilisent leurs espaces de travail.\n\nTous les outils ne sont pas accessibles à chaque compte ; certains nécessitent un rôle, une vérification ou une approbation. Dites-moi ce que vous souhaitez faire et je vous guiderai étape par étape.',
    },
  },
  {
    key: 'series_and_reading',
    phrases: [
      'find series', 'read a series', 'read episodes', 'where are series', 'how do series work',
      'find articles', 'read articles on kentexa', 'subscribe to series', 'follow a series',
      'series kentexa', 'kusoma series', 'natafuta series', 'vipindi vya kusoma',
      'nawezaje kusoma episode', 'makala kentexa', 'natafuta makala', 'kujiunga na series',
      'ou trouver les series', 'lire les episodes', 'lire les articles',
    ],
    answers: {
      sw: 'Series na makala hukuwezesha kugundua na kusoma maudhui yanayochapishwa Kentexa. Ili kuanza:\n\n1. Fungua sehemu ya Series au eneo la kusoma linaloonekana kwenye akaunti yako.\n2. Chunguza mada na mfululizo uliopo, kisha fungua Series inayokuvutia.\n3. Soma utangulizi na maelezo ya Series ili kuelewa mada na mpangilio wa vipindi.\n4. Chagua episode unayotaka kusoma na ufuate mpangilio wa vipindi ikiwa ni mfululizo.\n5. Tumia chaguo la kufuatilia au kujiunga ikiwa linaonyeshwa, ili upate taarifa za machapisho mapya.\n6. Ikiwa ukurasa unaomba barua pepe kwa taarifa za baadaye, unaweza kuiweka kwa hiari kulingana na maelezo yanayoonyeshwa.\n\nKama unatafuta mada fulani, niambie mada hiyo nikusaidie kuitafuta. Upatikanaji wa vipengele vya kufuatilia au usajili hutegemea kile kinachoonyeshwa kwenye Series husika.',
      en: 'Series and articles help you discover and read content published on Kentexa. To get started:\n\n1. Open the Series area or the reading section available on your account.\n2. Browse the available topics and series, then open one that interests you.\n3. Read the introduction and description to understand the subject and episode order.\n4. Choose an episode to read and follow the episode order when it is a continuing series.\n5. Use a follow or join option if one is displayed, so you can receive updates about new publications.\n6. If the page offers an email field for future updates, you may provide it voluntarily as described on the page.\n\nTell me the subject you are interested in and I can help you look for it. Following and subscription options depend on what the particular Series page provides.',
      fr: 'Les séries et les articles vous permettent de découvrir et de lire les contenus publiés sur Kentexa. Pour commencer :\n\n1. Ouvrez l’espace Séries ou la section de lecture disponible sur votre compte.\n2. Parcourez les sujets et les séries disponibles, puis ouvrez celle qui vous intéresse.\n3. Lisez la présentation pour comprendre le sujet et l’ordre des épisodes.\n4. Choisissez un épisode et suivez l’ordre de lecture s’il s’agit d’une série continue.\n5. Utilisez l’option Suivre ou Rejoindre si elle est affichée pour recevoir des informations sur les nouvelles publications.\n6. Si la page propose un champ e-mail pour recevoir de futures informations, vous pouvez le renseigner volontairement selon les indications affichées.\n\nDites-moi le sujet qui vous intéresse et je pourrai vous aider à le rechercher. Les options de suivi et d’abonnement dépendent de la page de la série.',
    },
  },
  {
    key: 'seller_shop_growth_basics',
    phrases: [
      'improve my kentexa shop', 'grow my shop on kentexa', 'get more customers for my shop',
      'how to sell more on kentexa', 'make my product listing better', 'improve product listings',
      'seller tips', 'help me manage my online shop', 'how do i attract buyers',
      'boresha duka langu', 'niongezeje wateja dukani', 'nataka kuuza zaidi kentexa',
      'niboresheje bidhaa zangu', 'ushauri kwa muuzaji', 'jinsi ya kupata wateja',
      'ameliorer ma boutique', 'attirer plus de clients', 'vendre plus sur kentexa',
    ],
    answers: {
      sw: 'Ili kuboresha duka lako Kentexa, anza na mambo haya:\n\n1. **Kamilisha wasifu wa biashara:** weka jina linalotambulika, maelezo sahihi, eneo au maeneo unayohudumia na njia za mawasiliano zinazotakiwa.\n2. **Tengeneza katalogi inayoeleweka:** kila bidhaa iwe na jina maalumu, kundi sahihi, bei ya sasa, idadi ya stoo na maelezo yanayoeleza matumizi na sifa zake.\n3. **Tumia picha halisi na zinazoonekana vizuri:** piga picha safi za bidhaa yenyewe kutoka pembe tofauti. Usitumie picha inayoweza kumpotosha mnunuzi.\n4. **Weka bei na stoo sahihi:** hakikisha bei unayotangaza na idadi iliyopo vinaendana na hali halisi. Sasisha taarifa bidhaa zinapouzwa au bei inapobadilika.\n5. **Jibu wateja kwa wakati:** angalia Inbox mara kwa mara, jibu maswali kwa uwazi na usiahidi bidhaa au muda wa delivery usioweza kutimiza.\n6. **Shughulikia oda kwa umakini:** kagua oda mpya, thibitisha taarifa, fuata hatua zinazoonyeshwa na sasisha mteja kuhusu usafirishaji.\n7. **Tumia maudhui kujenga uaminifu:** chapisha Moments au post zinazoonyesha bidhaa, matumizi yake, huduma na taarifa muhimu za biashara yako.\n8. **Pima kinachofanya kazi:** angalia bidhaa na maudhui yanayoleta maswali au oda, kisha boresha maelezo na namna unavyowasilisha bidhaa.\n\nUsibadilishe bei, stoo au sifa za bidhaa kwa kubahatisha. Ukiwa tayari, niambie changamoto yako kubwa—bidhaa chache, picha, bei, kupata wateja au kushughulikia oda—tuanze na hatua moja.',
      en: 'To improve your Kentexa shop, start with these practical basics:\n\n1. **Complete your business profile:** use a recognisable name, accurate description, service or business location, and the contact details requested.\n2. **Build a clear catalogue:** give each product a specific name, correct category, current price, stock quantity, and a description explaining its uses and features.\n3. **Use clear, genuine photos:** take well-lit photos of the actual product from useful angles. Avoid images that could mislead buyers.\n4. **Keep prices and stock accurate:** make sure advertised prices and available quantities reflect reality. Update them when items sell or prices change.\n5. **Respond promptly:** check Inbox regularly, answer questions clearly, and do not promise stock or delivery times you cannot provide.\n6. **Handle orders carefully:** review new orders, verify the details, follow the actions shown, and keep customers informed about delivery.\n7. **Use content to build trust:** publish Moments or posts that show your products, how they are used, your services, and useful business updates.\n8. **Learn from customer interest:** notice which products and posts generate questions or orders, then improve your descriptions and presentation.\n\nNever guess product prices, stock, or specifications. Tell me your biggest challenge—few listings, photos, pricing, attracting customers, or handling orders—and we can work on one practical step.',
      fr: 'Pour améliorer votre boutique Kentexa, commencez par ces actions :\n\n1. **Complétez le profil de votre entreprise :** utilisez un nom reconnaissable, une description exacte, votre zone d’activité et les coordonnées demandées.\n2. **Organisez votre catalogue :** donnez à chaque produit un nom précis, une catégorie correcte, un prix actuel, une quantité en stock et une description utile.\n3. **Ajoutez des photos réelles et nettes :** photographiez le produit sous plusieurs angles avec un bon éclairage. Évitez les images trompeuses.\n4. **Maintenez les prix et le stock à jour :** les informations affichées doivent correspondre à la réalité.\n5. **Répondez rapidement :** consultez régulièrement la messagerie, répondez clairement et ne promettez pas un stock ou un délai de livraison incertain.\n6. **Traitez les commandes avec soin :** vérifiez les nouvelles commandes, suivez les étapes affichées et informez les clients de la livraison.\n7. **Publiez du contenu utile :** utilisez Moments ou les publications pour présenter vos produits, leur utilisation et votre activité.\n8. **Observez les réactions :** repérez les produits et publications qui suscitent des questions ou des commandes, puis améliorez leur présentation.\n\nN’inventez jamais les prix, le stock ou les caractéristiques d’un produit. Dites-moi votre principal défi — catalogue, photos, prix, clients ou commandes — et nous avancerons étape par étape.',
    },
  },
  {
    key: 'service_provider_growth_basics',
    phrases: [
      'grow my service business', 'get more service customers', 'improve my service provider profile',
      'how to promote my services', 'how can customers find my services', 'service provider tips',
      'boresha huduma zangu', 'nipateje wateja wa huduma', 'nataka kukuza biashara ya huduma',
      'nitangazaje huduma zangu', 'boresha wasifu wa mtoa huduma',
      'developper mon activite de services', 'trouver plus de clients pour mes services',
      'ameliorer mon profil prestataire', 'promouvoir mes services',
    ],
    answers: {
      sw: `Ili kukuza huduma zako Kentexa na kuwasaidia wateja wakupate:

1. **Kamilisha wasifu wa mtoa huduma:** tumia jina linalotambulika, maelezo sahihi ya biashara na eneo unalohudumia.
2. **Orodhesha huduma zako kwa uwazi:** chagua kundi linalofaa na eleza kila huduma unayotoa. Usiorodheshe huduma ambazo huwezi kutoa.
3. **Eleza kazi na mipaka yake:** fafanua mteja atapata nini, mahitaji ya awali na kama huduma inafanyika eneo la mteja au sehemu nyingine.
4. **Weka bei kwa uaminifu:** ikiwa sehemu ya bei au makadirio ipo, weka taarifa unazoweza kuthibitisha. Ikiwa gharama hutegemea kazi, eleza kuwa mteja anahitaji kupata makadirio baada ya maelezo zaidi.
5. **Onyesha mifano halisi:** tumia picha za kazi zako mwenyewe pale zinapokubalika, na usidai kuwa picha au kazi ni yako ikiwa si kweli.
6. **Jibu maombi kupitia Inbox:** uliza maelezo muhimu, kubaliana na mteja kuhusu kazi, gharama na muda kabla ya kuanza.
7. **Sasisha taarifa zako:** badilisha eneo, upatikanaji na huduma pale hali inapobadilika. Tumia Moments au post kushiriki taarifa muhimu za kazi zako.

Usiahidi muda, ubora au gharama usizoweza kutimiza. Mteja akitafuta huduma, anaweza kuvinjari kundi na eneo linalomhusu. Niambie huduma unayotoa nikusaidie kuboresha maelezo yake.`,
      en: `To grow your services on Kentexa and help customers find you:

1. **Complete your service-provider profile:** use a recognisable name, accurate business details, and the area you serve.
2. **List your services clearly:** choose a relevant category and describe each service you actually provide. Do not list work you cannot do.
3. **Explain the scope:** tell customers what is included, any requirements, and whether you work at the customer’s location or elsewhere.
4. **Be clear about pricing:** if a price or estimate field is available, enter information you can stand behind. If the cost depends on the job, explain that you need more details before quoting.
5. **Show genuine examples:** use photos of your own work where supported. Never present someone else’s work as yours.
6. **Respond through Inbox:** ask for the details needed, then agree on the work scope, cost, and timing with the customer before starting.
7. **Keep your information current:** update your service area, availability, and services when they change. Use Moments or posts to share useful updates about your work.

Do not promise a timeline, quality, or price you cannot deliver. Customers can browse services by relevant category and area. Tell me what service you offer and I can help improve its description.`,
      fr: `Pour développer vos services sur Kentexa et aider les clients à vous trouver :

1. **Complétez votre profil de prestataire :** indiquez un nom reconnaissable, des informations exactes et votre zone d’intervention.
2. **Présentez clairement vos services :** choisissez une catégorie pertinente et décrivez les prestations que vous proposez réellement.
3. **Précisez le périmètre :** expliquez ce qui est inclus, les conditions nécessaires et le lieu d’intervention.
4. **Soyez transparent sur les tarifs :** si un champ de prix ou de devis est disponible, indiquez des informations fiables. Si le coût dépend du travail, précisez que des détails sont nécessaires avant de proposer un devis.
5. **Montrez des exemples authentiques :** utilisez des photos de vos propres réalisations lorsque cette option est disponible. Ne présentez pas le travail d’autrui comme le vôtre.
6. **Répondez dans la messagerie :** demandez les précisions nécessaires et convenez du travail, du coût et du délai avec le client avant de commencer.
7. **Actualisez vos informations :** mettez à jour votre zone, vos disponibilités et vos services. Utilisez Moments ou les publications pour partager des informations utiles.

Ne promettez pas un délai, une qualité ou un prix que vous ne pouvez pas respecter. Les clients peuvent rechercher des services par catégorie et zone. Dites-moi quel service vous proposez et je vous aiderai à améliorer sa présentation.`,
    },
  },
  {
    key: 'community_creator_growth',
    phrases: [
      'grow my community', 'build an active community', 'get members to participate',
      'how to manage my community', 'start a community on kentexa', 'community admin tips',
      'grow my audience on kentexa', 'get more engagement on my posts', 'content creator tips',
      'jinsi ya kukuza jumuiya', 'ongeza wanachama jumuiya', 'fanya jumuiya iwe hai',
      'kusimamia jumuiya yangu', 'anzisha jumuiya kentexa', 'napataje ushiriki kwenye post',
      'ukuaji wa maudhui', 'ushauri kwa mtengeneza maudhui',
      'developper ma communaute', 'animer une communaute', 'gerer ma communaute',
      'augmenter engagement publications', 'conseils createur contenu',
    ],
    answers: {
      sw: `Ili kujenga Jumuiya yenye ushiriki na kukuza maudhui yako Kentexa:

1. **Chagua lengo linaloeleweka:** eleza Jumuiya inahusu nini na watu gani watafaidika nayo.
2. **Andika maelezo mazuri:** tumia jina linaloeleweka na maelezo yanayoonyesha mada, manufaa na aina ya mijadala inayokubalika.
3. **Weka mazingira mazuri:** eleza kanuni za heshima, mada zinazofaa na namna ya kushughulikia spam au tabia isiyofaa.
4. **Anza na maudhui yenye manufaa:** chapisha swali, mwongozo, mjadala au taarifa inayohusiana na mada ya Jumuiya.
5. **Shirikisha wanachama:** uliza maswali yanayoweza kujibiwa, karibisha uzoefu na jibu michango yao kwa heshima.
6. **Dumisha mwendelezo:** chapisha mara kwa mara kwa ratiba unayoweza kuisimamia; ubora ni muhimu kuliko wingi.
7. **Tumia Moments na post:** shiriki taarifa fupi kuhusu shughuli au mada zako na uwaalike watu wanaoweza kuvutiwa kujiunga.
8. **Jifunze kutokana na mwitikio:** angalia mada zinazoleta mazungumzo yenye manufaa na boresha maudhui yako.

Usitumie akaunti bandia, spam au ahadi za kupotosha ili kuongeza wanachama. Kama unasimamia Jumuiya, fuata zana za usimamizi zinazoonekana kwenye akaunti yako. Niambie mada ya Jumuiya yako nikusaidie kuandaa maelezo au wazo la post ya kwanza.`,
      en: `To build an active Kentexa Community and grow your content:

1. **Choose a clear purpose:** explain what the Community is about and who will benefit from it.
2. **Write a useful description:** choose a recognisable name and describe its topic, value, and the discussions that belong there.
3. **Create a healthy environment:** set expectations for respectful participation and explain how spam or inappropriate behaviour should be handled.
4. **Start with useful content:** publish a question, guide, discussion, or update that fits the Community topic.
5. **Invite participation:** ask questions people can answer, welcome their experiences, and respond respectfully.
6. **Be consistent:** publish on a schedule you can maintain; useful content matters more than volume.
7. **Use Moments and posts:** share short updates about your activities or subject and invite genuinely interested people to join.
8. **Learn from responses:** notice which topics lead to useful discussion and improve your future content.

Do not use fake accounts, spam, or misleading promises to inflate membership. If you manage a Community, use the moderation tools actually shown in your account. Tell me your Community topic and I can help draft its description or first post.`,
      fr: `Pour créer une communauté active sur Kentexa et développer vos contenus :

1. **Définissez un objectif clair :** expliquez le sujet de la communauté et les personnes auxquelles elle s’adresse.
2. **Rédigez une description utile :** choisissez un nom reconnaissable et présentez le thème, l’intérêt et les discussions attendues.
3. **Favorisez un environnement sain :** encouragez le respect et précisez comment gérer le spam ou les comportements inappropriés.
4. **Commencez par un contenu utile :** publiez une question, un guide, une discussion ou une information liée au thème.
5. **Encouragez la participation :** posez des questions accessibles, accueillez les expériences et répondez avec respect.
6. **Soyez régulier :** publiez selon un rythme que vous pouvez tenir ; la qualité compte davantage que la quantité.
7. **Utilisez Moments et les publications :** partagez des informations courtes sur vos activités et invitez les personnes réellement intéressées.
8. **Tirez des enseignements des réactions :** repérez les sujets qui suscitent des échanges utiles et améliorez vos prochains contenus.

N’utilisez pas de faux comptes, de spam ou de promesses trompeuses pour augmenter artificiellement le nombre de membres. Si vous gérez une communauté, utilisez les outils de modération réellement disponibles dans votre compte. Dites-moi le thème de votre communauté et je peux vous aider à rédiger sa description ou sa première publication.`,
    },
  },
  {
    key: 'classified_buyer_safety',
    phrases: [
      'how to buy safely from a classified ad', 'how do i contact a classified seller safely',
      'classified ad safety', 'avoid scams on classified ads', 'buy second hand safely',
      'usalama wa kununua kwa matangazo', 'ninunueje salama kwenye tangazo', 'namwasilianaje na mtangazaji',
      'kuepuka utapeli kwenye matangazo', 'tahadhari kabla ya kununua mtumba',
    ],
    answers: {
      sw: `Unaponunua kupitia tangazo la kawaida, unawasiliana moja kwa moja na mtangazaji. Hii si sawa na oda ya duka inayopitia Checkout ya Kentexa. Tutapitia tahadhari moja baada ya nyingine:
1. Fungua tangazo na soma maelezo yote, hali ya bidhaa, bei, picha na eneo.
2. Kagua wasifu wa mtangazaji na taarifa za biashara zinazoonekana. Taarifa hizo si dhamana kamili ya uaminifu.
3. Tumia kitufe cha mawasiliano kinachoonyeshwa kwenye tangazo. Uliza kama bidhaa bado ipo na omba maelezo au picha za ziada.
4. Kubaliana wazi kuhusu bei ya mwisho, mahali pa kukutana au namna ya kupokea bidhaa, na nani atalipa gharama za usafiri.
5. Ikiwezekana, kagua bidhaa mwenyewe kabla ya kulipa. Epuka kutuma fedha mapema kwa mtu usiyemfahamu.
6. Usishiriki PIN, OTP au namba za siri. Epuka viungo vya malipo visivyo rasmi, shinikizo la kulipa haraka na ofa zisizoaminika.
7. Hifadhi mazungumzo na taarifa za tangazo. Ukiona dalili za utapeli, acha muamala na tumia njia ya kuripoti inayopatikana Kentexa.`,
      en: `When buying through a classified ad, you contact the advertiser directly. This is different from a store order placed through Kentexa Checkout. Let’s go through the precautions one at a time:
1. Open the listing and read the full description, item condition, price, photos, and location.
2. Review the advertiser’s profile and any visible business information. These details do not guarantee trustworthiness.
3. Use the contact option shown on the listing. Ask whether the item is still available and request extra details or photos.
4. Agree clearly on the final price, meeting or collection arrangements, and who is responsible for transport costs.
5. Where possible, inspect the item yourself before paying. Avoid advance payments to strangers.
6. Never share your PIN, OTP, or security codes. Avoid unofficial payment links, pressure to pay immediately, and suspicious offers.
7. Keep the conversation and listing details. If something looks fraudulent, stop the transaction and use the reporting option available on Kentexa.`,
      fr: `Lors d’un achat par petite annonce, vous contactez directement l’annonceur. Ce n’est pas la même chose qu’une commande de boutique passée via le paiement Kentexa. Voici les précautions à suivre :
1. Ouvrez l’annonce et lisez la description, l’état de l’article, le prix, les photos et le lieu.
2. Consultez le profil de l’annonceur et les informations commerciales visibles. Cela ne garantit pas sa fiabilité.
3. Utilisez le moyen de contact affiché. Demandez si l’article est toujours disponible et demandez des détails ou photos supplémentaires.
4. Convenez clairement du prix final, du lieu de rencontre ou de retrait et des frais de transport.
5. Si possible, inspectez l’article avant de payer. Évitez les paiements anticipés à des inconnus.
6. Ne partagez jamais votre code PIN, OTP ou code de sécurité. Évitez les liens de paiement non officiels et les pressions pour payer rapidement.
7. Conservez les échanges et les détails de l’annonce. En cas de suspicion de fraude, arrêtez la transaction et utilisez le signalement disponible sur Kentexa.`,
    },
  },
  {
    key: 'digital_product_purchase',
    phrases: [
      'how do i buy a digital product', 'how to purchase digital products on kentexa',
      'download a digital purchase', 'access my digital product', 'digital product order',
      'ninunuaje bidhaa ya kidijitali', 'napataje bidhaa ya kidijitali baada ya kulipa',
      'nawezaje kupakua nilichonunua', 'oda ya bidhaa ya kidijitali',
    ],
    answers: {
      sw: `Bidhaa za kidijitali hazihitaji usafirishaji wa kifurushi kama bidhaa za kawaida. Fuata maelekezo yanayoonyeshwa kwenye bidhaa na oda yako:
1. Fungua ukurasa wa bidhaa na hakiki aina ya faili au maudhui unayonunua, maelezo na bei.
2. Bonyeza kitufe cha kununua kinachoonyeshwa kwenye ukurasa wa bidhaa. Usitarajie kitufe cha usafirishaji ikiwa bidhaa ni ya kidijitali.
3. Kwenye Checkout, kagua taarifa za oda na tumia njia ya malipo inayoonyeshwa.
4. Baada ya malipo, fungua Oda Zangu na uchague oda husika.
5. Ikiwa ukurasa wa oda unaonyesha kitufe au maelekezo ya kufungua au kupakua bidhaa, fuata hatua hizo. Kama hakuna njia ya kupata bidhaa, wasiliana na muuzaji au msaada wa Kentexa kupitia chaguo linaloonekana.
6. Usishiriki faili, kiungo binafsi au taarifa za akaunti yako na mtu usiyemwamini.`,
      en: `Digital products do not need parcel shipping like physical goods. Follow the instructions shown on the product and order:
1. Open the product page and review what digital content or file is included, its description, and price.
2. Tap the purchase button actually shown on that product page. Do not expect a shipping option when the item is digital.
3. At Checkout, review the order and use one of the payment methods displayed.
4. After payment, open My Orders and select the relevant order.
5. If the order page provides an access or download button or instructions, follow them. If no access method appears, contact the seller or Kentexa support using the available option.
6. Do not share private files, personal access links, or account details with anyone you do not trust.`,
      fr: `Les produits numériques ne nécessitent pas d’expédition de colis comme les articles physiques. Suivez les indications affichées sur le produit et la commande :
1. Ouvrez la fiche du produit et vérifiez le contenu ou le fichier inclus, sa description et son prix.
2. Touchez le bouton d’achat réellement affiché sur cette fiche. Ne vous attendez pas à une livraison physique pour un produit numérique.
3. Au paiement, vérifiez la commande et utilisez l’un des moyens de paiement proposés.
4. Après le paiement, ouvrez Mes commandes et sélectionnez la commande concernée.
5. Si la commande affiche un bouton ou des instructions d’accès ou de téléchargement, suivez-les. Si aucun accès n’est proposé, contactez le vendeur ou le support Kentexa via l’option disponible.
6. Ne partagez pas de fichiers privés, de liens d’accès personnels ou les informations de votre compte avec des personnes inconnues.`,
    },
  },
  {
    key: 'series_creator_basics',
    phrases: [
      'create a series on kentexa', 'publish my own series', 'write episodes for kentexa',
      'how do i become a series author', 'grow my readership', 'publish articles on kentexa',
      'nataka kuandika series kentexa', 'nichapisheje series yangu', 'kuandika episode',
      'kuwa mwandishi wa series', 'kukuza wasomaji wa makala', 'chapisha makala kentexa',
      'creer une serie sur kentexa', 'publier ma propre serie', 'ecrire des episodes',
      'devenir auteur de serie', 'publier des articles kentexa',
    ],
    answers: {
      sw: `Ukitaka kuandika na kushiriki Series au makala Kentexa, zingatia hatua hizi:

1. **Chagua mada yenye lengo:** amua unataka kuwafundisha, kuwasaidia au kuwaburudisha wasomaji kuhusu nini.
2. **Panga muundo kabla ya kuchapisha:** kwa Series, andaa mpangilio wa vipindi na hakikisha kila episode inaendeleza mada kuu.
3. **Andika kwa uwazi:** tumia kichwa kinachoeleweka, aya fupi na mifano inayomsaidia msomaji. Hakikisha taarifa muhimu ni sahihi.
4. **Tumia maudhui yako au yenye ruhusa:** usichapishe kazi ya mtu mwingine kana kwamba ni yako. Heshimu haki za picha, maandishi na vyanzo.
5. **Kagua kabla ya kuchapisha:** sahihisha makosa, hakiki majina na taarifa, na hakikisha episode iko kwenye mpangilio unaotaka.
6. **Endeleza uhusiano na wasomaji:** jibu maoni yanapopatikana na shiriki taarifa kuhusu episode mpya kupitia post au Moments.
7. **Boresha kutokana na mwitikio:** angalia maswali na mada zinazowavutia wasomaji ili kupanga machapisho yajayo.

Chaguo za kuunda au kuchapisha hutegemea ruhusa na zana zinazoonekana kwenye akaunti yako. Usiahidi usajili, mapato au malipo kwa wasomaji isipokuwa mfumo unaonyesha wazi kuwa huduma hiyo inapatikana. Niambie mada yako nikusaidie kupanga muhtasari wa Series.`,
      en: `If you want to write and share a Series or articles on Kentexa, use these basics:

1. **Choose a clear purpose:** decide what you want readers to learn, understand, or enjoy.
2. **Plan the structure:** for a Series, outline the episodes and make sure each one develops the central topic.
3. **Write clearly:** use a descriptive title, short sections, and examples that help readers. Check important facts.
4. **Use your own or authorised material:** do not present someone else’s work as yours. Respect rights to text, images, and sources.
5. **Review before publishing:** correct errors, verify names and details, and check the episode order.
6. **Build a relationship with readers:** respond to comments where available and share updates about new episodes through posts or Moments.
7. **Improve from feedback:** notice readers’ questions and interests when planning future content.

Creation and publishing options depend on the permissions and tools shown in your account. Do not promise subscriptions, earnings, or reader payments unless the platform explicitly shows that such a feature is available. Tell me your topic and I can help outline your Series.`,
      fr: `Si vous souhaitez écrire et partager une série ou des articles sur Kentexa, voici quelques conseils :

1. **Choisissez un objectif clair :** décidez ce que les lecteurs pourront apprendre, comprendre ou apprécier.
2. **Préparez la structure :** pour une série, planifiez les épisodes et veillez à ce que chacun développe le sujet principal.
3. **Rédigez clairement :** choisissez un titre précis, des sections courtes et des exemples utiles. Vérifiez les informations importantes.
4. **Utilisez vos propres contenus ou des contenus autorisés :** ne présentez pas le travail d’autrui comme le vôtre. Respectez les droits sur les textes, images et sources.
5. **Relisez avant publication :** corrigez les erreurs, vérifiez les noms et les détails, et contrôlez l’ordre des épisodes.
6. **Échangez avec les lecteurs :** répondez aux commentaires lorsqu’ils sont disponibles et partagez les nouveautés par des publications ou Moments.
7. **Tenez compte des réactions :** observez les questions et les sujets qui intéressent les lecteurs pour préparer la suite.

Les options de création et de publication dépendent des autorisations et des outils affichés dans votre compte. Ne promettez pas d’abonnements, de revenus ou de paiements aux lecteurs sauf si la plateforme indique explicitement que cette fonction existe. Dites-moi votre sujet et je peux vous aider à préparer le plan de votre série.`,
    },
  },
  {
    key: 'buyer_smart_purchase',
    phrases: [
      'how to buy safely on kentexa', 'how do i check a seller before buying',
      'how to avoid scams when buying online', 'is this seller trustworthy',
      'what should i check before ordering', 'safe online shopping tips',
      'ninunueje salama kentexa', 'namkaguaje muuzaji kabla ya kununua',
      'nijueje kama muuzaji ni mwaminifu', 'kuepuka utapeli wakati wa kununua',
      'mambo ya kuangalia kabla ya kuagiza', 'ushauri wa kununua mtandaoni',
      'comment acheter en toute securite sur kentexa', 'verifier un vendeur avant achat',
      'eviter les arnaques achat en ligne', 'conseils achat en ligne securise',
    ],
    answers: {
      sw: `Kabla ya kununua bidhaa Kentexa, chukua muda kukagua taarifa hizi:

1. **Soma tangazo lote:** hakiki jina, maelezo, picha, hali ya bidhaa, bei na taarifa za bidhaa zinazohusika.
2. **Kagua muuzaji:** fungua wasifu au duka la muuzaji, soma taarifa zake na mapitio yanayoonekana. Mapitio pekee si dhamana ya usalama.
3. **Uliza maswali muhimu:** thibitisha ukubwa, rangi, modeli, hali ya bidhaa, stoo na gharama za usafirishaji kabla ya kuagiza.
4. **Linganisha chaguo:** usikimbilie bei ya chini isiyoeleweka; linganisha maelezo, ubora unaoelezwa na masharti ya mauzo.
5. **Tumia utaratibu rasmi wa oda:** weka oda kupitia Kentexa na tumia njia za malipo zinazoonyeshwa kwenye Checkout au ndani ya oda. Usitume pesa kwa namba binafsi isiyoonyeshwa kwenye mtiririko rasmi.
6. **Hifadhi kumbukumbu:** hifadhi namba ya oda, risiti na mazungumzo muhimu.
7. **Kagua unapopokea:** linganisha bidhaa uliyopokea na maelezo ya oda. Ikiwa kuna tatizo, tumia njia rasmi ya mawasiliano au msaada inayoonekana kwenye Kentexa.

Usishiriki PIN, nenosiri au code za uthibitisho. Usikubali kushinikizwa kufanya malipo nje ya utaratibu rasmi. Niambie unataka kununua bidhaa gani nikusaidie kuandaa maswali ya kumuuliza muuzaji.`,
      en: `Before buying a product on Kentexa, take time to check the following:

1. **Read the full listing:** review the title, description, photos, item condition, price, and relevant product details.
2. **Check the seller:** open the seller’s profile or shop and review the information and visible feedback. Reviews alone are not a guarantee of safety.
3. **Ask important questions:** confirm size, colour, model, condition, stock, and delivery costs before ordering.
4. **Compare options:** do not rush into an unusually low or unclear offer; compare descriptions, stated quality, and sale terms.
5. **Use the official order flow:** place the order through Kentexa and use payment methods shown at Checkout or inside the order. Do not send money to a personal number outside the official flow.
6. **Keep records:** save the order number, receipt, and important conversation details.
7. **Check the item on arrival:** compare what you receive with the order details. If there is a problem, use the official contact or support options shown on Kentexa.

Never share your PIN, password, or verification codes. Do not let anyone pressure you into paying outside the official process. Tell me what you want to buy and I can help prepare questions for the seller.`,
      fr: `Avant d’acheter un produit sur Kentexa, prenez le temps de vérifier les points suivants :

1. **Lisez toute l’annonce :** vérifiez le titre, la description, les photos, l’état de l’article, le prix et les détails utiles.
2. **Examinez le vendeur :** ouvrez son profil ou sa boutique et consultez les informations et avis visibles. Les avis ne garantissent pas à eux seuls la sécurité.
3. **Posez les bonnes questions :** confirmez la taille, la couleur, le modèle, l’état, le stock et les frais de livraison avant de commander.
4. **Comparez les offres :** ne vous précipitez pas sur un prix anormalement bas ou peu clair ; comparez les descriptions et les conditions de vente.
5. **Utilisez le parcours officiel :** passez commande sur Kentexa et utilisez les moyens de paiement affichés au paiement ou dans la commande. N’envoyez pas d’argent à un numéro personnel en dehors du parcours officiel.
6. **Conservez les preuves :** gardez le numéro de commande, le reçu et les échanges importants.
7. **Vérifiez à la réception :** comparez l’article reçu avec les détails de la commande. En cas de problème, utilisez les moyens de contact ou d’assistance officiels affichés sur Kentexa.

Ne partagez jamais votre code PIN, votre mot de passe ou vos codes de vérification. Ne vous laissez pas pousser à payer en dehors du processus officiel. Dites-moi ce que vous souhaitez acheter et je peux vous aider à préparer les questions à poser au vendeur.`,
    },
  },
  {
    key: 'account_access',
    phrases: [
      'create an account', 'sign up on kentexa', 'register on kentexa', 'join kentexa',
      'how do i register', 'how can i create my account', 'i cannot log in', 'i cant log in',
      'forgot my password', 'reset my password', 'change my password', 'password is not working',
      'fungua akaunti', 'jisajili kentexa', 'nataka kujisajili', 'nawezaje kufungua akaunti',
      'nimesahau password', 'nimesahau nenosiri', 'siwezi kuingia', 'akaunti yangu haifunguki',
      'creer un compte', 'm inscrire sur kentexa', 'je ne peux pas me connecter',
      'mot de passe oublie', 'reinitialiser mon mot de passe',
    ],
    answers: {
      sw: 'Kuhusu akaunti yako: kwa kujisajili, fungua Kentexa na chagua kujiunga, kisha fuata hatua za jina na namba ya simu. Ukiombwa, thibitisha namba kwa SMS. Kama tayari una akaunti, chagua Ingia. Ukisahau nenosiri, tumia chaguo la kusahau nenosiri kwenye ukurasa wa kuingia. Usimpe mtu yeyote nenosiri au code ya SMS.',
      en: 'For your account: to register, open Kentexa and choose Sign Up, then follow the steps for your name and phone number. Verify your number by SMS if asked. If you already have an account, choose Log In. If you forgot your password, use the password-reset option on the login screen. Never share your password or SMS code.',
      fr: 'Pour votre compte : pour vous inscrire, ouvrez Kentexa et choisissez Inscription, puis suivez les étapes concernant votre nom et votre numéro de téléphone. Vérifiez le numéro par SMS si cela est demandé. Si vous avez déjà un compte, choisissez Connexion. En cas de mot de passe oublié, utilisez l’option de réinitialisation sur l’écran de connexion. Ne partagez jamais votre mot de passe ni votre code SMS.',
    },
  },
  {
    key: 'edit_profile',
    phrases: [
      'edit my profile', 'change my profile picture', 'update my profile', 'change my name',
      'update my personal details', 'edit account information', 'badilisha wasifu', 'hariri wasifu',
      'badilisha picha ya profile', 'nataka kubadilisha jina langu', 'nawezaje kurekebisha taarifa zangu',
      'modifier mon profil', 'changer ma photo de profil', 'mettre a jour mon profil',
    ],
    answers: {
      sw: 'Kuhariri wasifu wako: fungua Wasifu, chagua Hariri Wasifu, badilisha taarifa unazotaka na uhifadhi. Kwa picha, chagua sehemu ya picha ya wasifu na pakia picha mpya. Tumia jina na taarifa sahihi ili watu wakutambue.',
      en: 'To edit your profile: open Profile, choose Edit Profile, update the details you want, and save. To change your photo, select the profile photo area and upload a new one. Use accurate details so people can recognise you.',
      fr: 'Pour modifier votre profil : ouvrez Profil, choisissez Modifier le profil, mettez à jour les informations souhaitées puis enregistrez. Pour changer votre photo, sélectionnez la zone de la photo de profil et ajoutez une nouvelle image. Utilisez des informations exactes.',
    },
    actionPage: 'MyProfile',
    labels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
  },
  {
    key: 'social_engagement',
    phrases: [
      'like a post', 'unlike a post', 'comment on a post', 'reply to a post', 'share a post',
      'repost something', 'save a post', 'bookmark a post', 'how do i interact with posts',
      'kupenda post', 'kulike post', 'kutoa maoni', 'andika comment', 'jibu post', 'shiriki post',
      'hifadhi post', 'nawezaje kushare post', 'commenter une publication', 'aimer une publication',
      'partager une publication', 'enregistrer une publication',
    ],
    answers: {
      sw: 'Kushiriki kwenye post: fungua Mwanzo na chagua post. Gusa Like kuonyesha umeipenda, Comment kuandika maoni, au Share kushiriki. Kwa post unayotaka kurudia kuiona, tumia Save ikiwa kitufe hicho kinaonekana. Repost hutegemea aina na ruhusa za post.',
      en: 'To interact with a post: open Home and choose the post. Tap Like to show you appreciate it, Comment to write a reply, or Share to share it. Use Save if you want to find the post later and that option is shown. Reposting depends on the post type and its permissions.',
      fr: 'Pour interagir avec une publication : ouvrez Accueil et choisissez la publication. Touchez J’aime, Commenter ou Partager. Utilisez Enregistrer si cette option est disponible pour retrouver la publication plus tard. Le repost dépend du type de publication et de ses autorisations.',
    },
    actionPage: 'Home',
    labels: { sw: 'Fungua Mwanzo', en: 'Open Home', fr: 'Ouvrir Accueil' },
  },
  {
    key: 'moments',
    phrases: [
      'post a moment', 'create a moment', 'upload a moment', 'view moments', 'where are moments',
      'how do i add to moments', 'weka moment', 'chapisha moment', 'ongeza picha kwenye moments',
      'naangalia moments wapi', 'nataka kuweka status', 'publier un moment', 'voir les moments',
      'ajouter une photo aux moments',
    ],
    answers: {
      sw: 'Moments ni sehemu ya kushiriki picha au video fupi zinazopatikana kwa muda. Fungua sehemu ya Moments, gusa kuongeza (+), chagua picha au video, kagua unachotaka kushiriki kisha chapisha. Unaweza kufungua Moments za watu wengine kutoka sehemu hiyo hiyo.',
      en: 'Moments let you share photos or short videos that are available for a limited time. Open Moments, tap Add (+), choose a photo or video, review it, and publish. You can view other people’s Moments from the same area.',
      fr: 'Les Moments vous permettent de partager des photos ou de courtes vidéos pendant une durée limitée. Ouvrez Moments, touchez Ajouter (+), choisissez une photo ou une vidéo, vérifiez-la puis publiez. Vous pouvez consulter les Moments des autres au même endroit.',
    },
    actionPage: 'Home',
    labels: { sw: 'Fungua Mwanzo', en: 'Open Home', fr: 'Ouvrir Accueil' },
  },
  {
    key: 'follow_people',
    phrases: [
      'follow someone', 'follow a person', 'unfollow someone', 'how do i follow people',
      'find people to follow', 'get more followers', 'follow a business', 'kumfuata mtu',
      'namfuataje mtu', 'nataka kupata followers', 'nawezaje kumfollow mtu', 'suivre quelqu un',
      'abonner a un profil', 'suivre une entreprise',
    ],
    answers: {
      sw: 'Kumfuata mtu au biashara: fungua wasifu wake, kagua taarifa zake kisha bonyeza Fuata (Follow) ikiwa kitufe kinaonekana. Machapisho mapya ya akaunti unazofuata yanaweza kuonekana kwenye Mwanzo. Unaweza kuacha kumfuata kupitia wasifu huo huo.',
      en: 'To follow a person or business: open their profile, review it, and tap Follow if the button is available. New posts from accounts you follow may appear in Home. You can unfollow from the same profile.',
      fr: 'Pour suivre une personne ou une entreprise : ouvrez son profil, consultez ses informations puis touchez Suivre si le bouton est disponible. Les nouvelles publications des comptes suivis peuvent apparaître dans Accueil. Vous pouvez vous désabonner depuis le même profil.',
    },
    actionPage: 'Home',
    labels: { sw: 'Fungua Mwanzo', en: 'Open Home', fr: 'Ouvrir Accueil' },
  },
  {
    key: 'business_profile',
    phrases: [
      'create a business profile', 'open a business profile', 'set up my business page',
      'add my business to kentexa', 'register my shop', 'create an online shop',
      'fungua wasifu wa biashara', 'ongeza biashara yangu kentexa', 'nataka kuweka biashara yangu',
      'naanzaje duka la mtandaoni', 'wasifu wa biashara', 'creer un profil entreprise',
      'ajouter mon entreprise sur kentexa', 'ouvrir une boutique en ligne',
    ],
    answers: {
      sw: 'Kuweka biashara yako Kentexa: fungua Wasifu → Biashara Zangu na ufuate chaguo la kuongeza biashara. Jaza jina na taarifa za biashara kisha hifadhi. Baada ya hapo unaweza kufungua dashibodi ya biashara na kuomba nafasi unazohitaji, kama Muuzaji au Mtoa Huduma. Baadhi ya nafasi zinahitaji uthibitisho na idhini.',
      en: 'To add your business to Kentexa: open Profile → My Businesses and choose the option to add a business. Enter the business name and details, then save. You can then open its dashboard and apply for the roles you need, such as Seller or Service Provider. Some roles require verification and approval.',
      fr: 'Pour ajouter votre entreprise sur Kentexa : ouvrez Profil → Mes entreprises et choisissez Ajouter une entreprise. Saisissez le nom et les informations de l’entreprise puis enregistrez. Vous pourrez ensuite ouvrir son tableau de bord et demander les rôles nécessaires, comme Vendeur ou Prestataire. Certains rôles nécessitent une vérification et une approbation.',
    },
    actionPage: 'MyBusinesses',
    labels: { sw: 'Biashara Zangu', en: 'My Businesses', fr: 'Mes entreprises' },
  },
  {
    key: 'payment_guidance',
    phrases: [
      'how do i pay', 'how to pay', 'how to pay with lipa number', 'how to pay with a lipa number', 'lipa number', 'lipa namba', 'payment methods', 'pay for my order', 'is payment safe', 'where do i pay',
      'payment failed', 'my payment is pending', 'lipa vipi', 'nalipaje', 'njia za malipo',
      'malipo ya oda', 'malipo yameshindikana', 'nimekwama kulipa', 'comment payer',
      'moyens de paiement', 'mon paiement a echoue',
    ],
    answers: {
      sw: 'Kulipa oda Kentexa:\\n1. Fungua Checkout au oda yako na chagua njia ya malipo inayoonyeshwa.\\n2. Ikiwa Lipa Namba ipo, ichague na soma maelekezo pamoja na jina la mpokeaji linaloonyeshwa.\\n3. Hakikisha kiasi na taarifa za mpokeaji zinaendana na oda kabla ya kuthibitisha malipo.\\n4. Kamilisha malipo kwenye huduma ya simu au benki kwa kufuata maelekezo rasmi. Usiwahi kushiriki PIN au OTP.\\n5. Hifadhi ujumbe au risiti ya malipo.\\n6. Rudi Kentexa, fungua Oda Zangu na hakiki hali ya malipo. Usichukulie oda kuwa imelipwa mpaka hali ithibitishwe kwenye mfumo. Usitume pesa kwa namba binafsi isiyoonyeshwa kwenye mtiririko rasmi wa oda.',
      en: 'To pay for a Kentexa order:\\n1. Open My Orders.\\n2. Find and open the order you want to pay for.\\n3. Open the payment section and tell me which payment methods are displayed.\\n4. If Lipa Namba is displayed, select it and read the recipient name shown.\\n5. Check the amount and recipient details against your order before confirming.\\n6. Complete payment using the official instructions. Never share your PIN or OTP.\\n7. Keep the payment confirmation or receipt, then return to My Orders to check the payment status. Never send money to a personal number that is not shown in the official order flow.',
      fr: 'Pour payer une commande Kentexa :\\n1. Ouvrez le paiement ou votre commande et choisissez un moyen de paiement réellement affiché.\\n2. Si Lipa Namba est proposé, sélectionnez-le et lisez les instructions ainsi que le nom du bénéficiaire affiché.\\n3. Vérifiez que le montant et les coordonnées du bénéficiaire correspondent à votre commande.\\n4. Effectuez le paiement via votre service mobile ou bancaire en suivant les instructions officielles. Ne partagez jamais votre code PIN ou OTP.\\n5. Conservez la confirmation ou le reçu.\\n6. Revenez sur Kentexa, ouvrez Mes commandes et vérifiez le statut du paiement. Ne considérez pas la commande comme payée avant la confirmation du système. N’envoyez jamais d’argent à un numéro personnel absent du parcours officiel.',
    },
    actionPage: 'MyOrders',
    labels: { sw: 'Oda Zangu', en: 'My Orders', fr: 'Mes commandes' },
  },
  {
    key: 'privacy_safety',
    phrases: [
      'keep my account safe', 'protect my account', 'is my account private', 'who can see my profile',
      'block someone', 'report an account', 'report a post', 'someone is harassing me',
      'usalama wa akaunti', 'linda akaunti yangu', 'faragha ya akaunti', 'zuia mtu', 'ripoti akaunti',
      'ripoti post', 'mtu ananisumbua', 'securiser mon compte', 'bloquer quelqu un',
      'signaler un compte', 'signaler une publication',
    ],
    answers: {
      sw: 'Kwa usalama na faragha: usishiriki nenosiri, PIN au code za SMS. Tumia nenosiri la kipekee na hakikisha taarifa za akaunti ni sahihi. Ikiwa mtu anakusumbua au unaona maudhui yasiyofaa, tumia chaguo la kuripoti au kuzuia ikiwa linaonekana kwenye wasifu au chapisho. Usitume taarifa zako za siri kwa mtu anayejifanya msaada.',
      en: 'For account safety and privacy: never share your password, PIN, or SMS codes. Use a unique password and keep your account details accurate. If someone harasses you or you see inappropriate content, use the Report or Block option when it is available on the profile or post. Do not send private information to someone pretending to be support.',
      fr: 'Pour protéger votre compte et votre vie privée : ne partagez jamais votre mot de passe, votre code PIN ou vos codes SMS. Utilisez un mot de passe unique et gardez vos informations à jour. En cas de harcèlement ou de contenu inapproprié, utilisez Signaler ou Bloquer si cette option apparaît sur le profil ou la publication. Ne transmettez pas vos informations confidentielles à une personne qui prétend être l’assistance.',
    },
  },
  {
    key: 'contact_support',
    phrases: [
      'contact kentexa support', 'talk to customer care', 'contact customer service',
      'i need help from kentexa', 'speak to support', 'how do i contact kentexa',
      'wasiliana na msaada', 'nataka kuongea na customer care', 'nahitaji msaada wa kentexa',
      'naongeaje na timu ya kentexa', 'contacter le support', 'parler au service client',
      'j ai besoin de l assistance kentexa',
    ],
    answers: {
      sw: 'Kama unahitaji msaada wa timu ya Kentexa, fungua Inbox na uangalie mazungumzo yako na Kentexa au anza mazungumzo mapya ikiwa chaguo hilo linaonekana. Eleza tatizo na ukurasa uliokuwa unatumia. Usitume nenosiri, PIN au code ya uthibitisho.',
      en: 'If you need help from the Kentexa team, open Inbox and look for your conversation with Kentexa, or start a new conversation if that option is shown. Explain the issue and which page you were using. Do not send your password, PIN, or verification code.',
      fr: 'Si vous avez besoin de l’aide de l’équipe Kentexa, ouvrez la messagerie et recherchez votre conversation avec Kentexa, ou démarrez une nouvelle conversation si cette option est proposée. Décrivez le problème et la page utilisée. N’envoyez jamais votre mot de passe, votre code PIN ou votre code de vérification.',
    },
    actionPage: 'SellerInbox',
    labels: { sw: 'Fungua Inbox', en: 'Open Inbox', fr: 'Ouvrir la messagerie' },
  },
  {
    key: 'seller_verification',
    phrases: [
      'verify my seller account', 'why is my shop not visible', 'seller application pending',
      'identity verification for seller', 'verify my identity', 'kitambulisho cha muuzaji',
      'uthibitisho wa muuzaji', 'duka langu halionekani', 'ombi langu la muuzaji',
      'verifier mon compte vendeur', 'ma boutique n apparait pas', 'verification identite vendeur',
    ],
    answers: {
      sw: 'Ikiwa duka lako halionekani, angalia hali ya ombi la muuzaji na uthibitisho wa kitambulisho kwenye Wasifu. Duka huonekana baada ya kitambulisho kuthibitishwa na ombi kuidhinishwa. Ikiwa kuna ujumbe wa hatua inayokosekana, fuata maelekezo yanayoonyeshwa.',
      en: 'If your shop is not visible, check your seller application and identity-verification status in Profile. A shop becomes visible after the identity check is complete and the application is approved. If a missing step is shown, follow the instructions displayed.',
      fr: 'Si votre boutique n’est pas visible, vérifiez l’état de votre demande de vendeur et de la vérification d’identité dans Profil. La boutique devient visible après la vérification de l’identité et l’approbation de la demande. Si une étape manque, suivez les instructions affichées.',
    },
    actionPage: 'MyProfile',
    labels: { sw: 'Fungua Wasifu', en: 'Open Profile', fr: 'Ouvrir le profil' },
  },

  {
    key: 'kentexa_founder',
    phrases: [
      'who founded kentexa', 'who is the founder of kentexa', 'kentexa founder',
      'who created kentexa', 'who started kentexa', 'founder of kentexa',
      'nani mwanzilishi wa kentexa', 'kentexa ilianzishwa na nani', 'nani alianzisha kentexa',
      'mwanzilishi kentexa ni nani', 'mwenye kentexa ni nani',
      'qui a fonde kentexa', 'fondateur de kentexa', 'qui a cree kentexa',
    ],
    answers: {
      sw: 'Mwanzilishi mkuu wa Kentexa ni **Kened Delly**, ambaye pia ndiye mwanzilishi wa **Bishoo Intelligence Systems (BIS)**. Kened Delly ni mwanafunzi aliyeacha masomo katika Chuo Kikuu cha Dar es Salaam, School of CONAS. Kwa sasa ndiye mwanzilishi wa BIS, kampuni ya ubunifu inayojihusisha na teknolojia za usalama. Kentexa ni sehemu ya safari yake ya kujenga mtandao unaounganisha watu, biashara, bidhaa, huduma na jumuiya kupitia ugunduzi, mawasiliano na biashara.',
      en: 'The primary founder of Kentexa is **Kened Delly**, who is also the founder of **Bishoo Intelligence Systems (BIS)**. Kened Delly is a discontinued student of the University of Dar es Salaam, School of CONAS. He is also the founder of BIS, an innovation company focused on security technology. Kentexa is part of his work to build a network connecting people, businesses, products, services, and communities through discovery, communication, and commerce.',
      fr: 'Le fondateur principal de Kentexa est **Kened Delly**, également fondateur de **Bishoo Intelligence Systems (BIS)**. Kened Delly a interrompu ses études à l’Université de Dar es Salaam, School of CONAS. Il est aussi le fondateur de BIS, une entreprise d’innovation spécialisée dans les technologies de sécurité. Kentexa s’inscrit dans son travail visant à connecter les personnes, les entreprises, les produits, les services et les communautés grâce à la découverte, à la communication et au commerce.',
    },
  },
  {
    key: 'bishoo_intelligence_systems',
    phrases: [
      'what is bishoo intelligence systems', 'what is bis', 'tell me about bis',
      'who founded bis', 'who founded bishoo intelligence systems',
      'bis company', 'bishoo intelligence systems founder',
      'bis ni nini', 'bishoo intelligence systems ni nini', 'nani alianzisha bis',
      'kampuni ya bis', 'bishoo intelligence systems ilianzishwa na nani',
      'qu est ce que bis', 'qui a fonde bis', 'bishoo intelligence systems',
    ],
    answers: {
      sw: '**Bishoo Intelligence Systems (BIS)** ni kampuni ya ubunifu inayojihusisha na teknolojia za usalama. Mwanzilishi wake ni **Kened Delly**, ambaye pia ndiye mwanzilishi mkuu wa Kentexa. BIS na Kentexa ni miradi yenye maeneo tofauti: BIS inalenga teknolojia za usalama, wakati Kentexa ni mtandao wa kijamii na biashara unaounganisha watu, biashara, bidhaa, huduma na jumuiya.',
      en: '**Bishoo Intelligence Systems (BIS)** is an innovation company focused on security technology. It was founded by **Kened Delly**, who is also the primary founder of Kentexa. BIS and Kentexa have different focuses: BIS works in security technology, while Kentexa is a social commerce network connecting people, businesses, products, services, and communities.',
      fr: '**Bishoo Intelligence Systems (BIS)** est une entreprise d’innovation spécialisée dans les technologies de sécurité. Elle a été fondée par **Kened Delly**, également fondateur principal de Kentexa. BIS et Kentexa ont des domaines différents : BIS se concentre sur les technologies de sécurité, tandis que Kentexa est un réseau social et commercial reliant les personnes, les entreprises, les produits, les services et les communautés.',
    },
  },
  {
    key: 'kentexa_purpose',
    phrases: [
      'why was kentexa created', 'what is the purpose of kentexa', 'why does kentexa exist',
      'what problem does kentexa solve', 'kentexa mission', 'kentexa vision',
      'kwa nini kentexa ilianzishwa', 'lengo la kentexa ni nini', 'kusudi la kentexa',
      'kwa nini kentexa ipo', 'kentexa inalenga nini', 'dhamira ya kentexa',
      'pourquoi kentexa existe', 'quel est le but de kentexa', 'mission de kentexa', 'vision de kentexa',
    ],
    answers: {
      sw: 'Lengo la Kentexa ni kuunganisha watu, biashara, bidhaa, huduma na jumuiya katika mtandao mmoja wa kijamii na biashara. Inalenga kurahisisha watu kugundua bidhaa na huduma, kuwasiliana, kushiriki maarifa na maudhui, na kufanya shughuli za biashara kwa kutumia zana zinazopatikana kwenye akaunti zao. Haya yanaeleza madhumuni ya jukwaa; kwa maelezo rasmi ya mission na vision, Ester anapaswa kutumia maandishi yaliyoidhinishwa kwenye ukurasa wa About Us wa Kentexa badala ya kubuni kauli mpya.',
      en: 'Kentexa’s purpose is to connect people, businesses, products, services, and communities in one social commerce network. It aims to make it easier to discover products and services, communicate, share knowledge and content, and carry out commerce using the tools available to each account. This describes the platform’s purpose; for the official mission and vision statements, Ester should rely on the approved wording on Kentexa’s About Us page rather than inventing new statements.',
      fr: 'Kentexa a pour objectif de connecter les personnes, les entreprises, les produits, les services et les communautés au sein d’un réseau social et commercial. La plateforme vise à faciliter la découverte de produits et services, la communication, le partage de connaissances et de contenus, ainsi que les activités commerciales grâce aux outils accessibles selon chaque compte. Cela décrit l’objectif de la plateforme ; pour les déclarations officielles de mission et de vision, Ester doit reprendre le texte approuvé de la page À propos de Kentexa plutôt que d’en inventer.',
    },
  },
];

const normalise = (value: string) => value.toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ').trim();

function languageOf(value: string): Language {
  const q = normalise(value);
  if (/\b(comment|bonjour|colis|vendre|boutique|je|mon|ma|compte|suivre|recevoir|publier|entreprise|mot|commande|panier|payer|livraison|messagerie|signaler|bloquer)\b/.test(q)) return 'fr';
  if (/\b(i|my|me|the|a|an|to|for|with|on|in|how|what|where|when|can|do|does|is|are|need|want|please|help|business|account|profile|follow|post|payment|order|seller|support)\b/.test(q)) return 'en';
  return 'sw';
}

export function answerFromExtendedResources(question: string): GuideAnswer | null {
  const q = normalise(question);
  const matches = RESOURCES.map((resource) => ({
    resource,
    score: resource.phrases.reduce((score, phrase) => {
      const p = normalise(phrase);
      return score + (q.includes(p) ? p.split(' ').length : 0);
    }, 0),
  })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);

  if (!matches.length || (matches.length > 1 && matches[0].score === matches[1].score)) return null;
  const { resource } = matches[0];
  const language = languageOf(question);
  return {
    answered: true,
    text: resource.answers[language],
    featureKeys: [resource.key],
    ...(resource.actionPage ? {
      actionPage: resource.actionPage,
      actionLabel: resource.labels?.[language],
    } : {}),
  };
}


/** Public, compact examples used only to classify a question into a reviewed lesson. */
export function getExtendedResourceIntents(): Array<{ key: string; examples: string[] }> {
  return RESOURCES.map((resource) => ({
    key: resource.key,
    examples: resource.phrases.slice(0, 3),
  }));
}

/** Resolve a classified intent to its reviewed answer; the model never writes the answer itself. */
export function answerFromExtendedResourceIntent(question: string, key: string): GuideAnswer | null {
  const resource = RESOURCES.find((item) => item.key === key);
  if (!resource) return null;
  const language = languageOf(question);
  return {
    answered: true,
    text: resource.answers[language],
    featureKeys: [resource.key],
    ...(resource.actionPage ? {
      actionPage: resource.actionPage,
      actionLabel: resource.labels?.[language],
    } : {}),
  };
}
