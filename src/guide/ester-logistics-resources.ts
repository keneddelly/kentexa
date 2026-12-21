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
    key: 'agent_service_standards',
    phrases: [
      'delivery agent best practices', 'how can i be a good kentexa agent',
      'agent customer service standards', 'manage parcel pickup jobs safely',
      'viwango vya kazi kwa wakala', 'wakala mzuri wa kentexa', 'huduma bora kwa wateja kama wakala',
      'usalama wa kuchukua na kupeleka mizigo', 'bonnes pratiques agent livraison',
      'qualite service agent kentexa', 'securite collecte colis',
    ],
    answers: {
      sw: 'Mambo muhimu ya kufanya kazi vizuri kama Wakala wa Kentexa:

1. **Kagua kazi kabla ya kukubali:** soma maeneo, maelezo na hatua zinazotakiwa. Kubali kazi unayoweza kutekeleza tu.
2. **Weka taarifa sahihi:** hakikisha kituo chako na upatikanaji vinaendana na mahali ulipo na uwezo wako wa kufanya kazi.
3. **Wasiliana kwa heshima:** mpigie au mtumie ujumbe mtumaji au mpokeaji inapohitajika, na toa taarifa sahihi kuhusu maendeleo ya kazi.
4. **Thibitisha kila makabidhiano:** tumia code rasmi ya tarakimu 6 kwenye hatua husika. Usimwombe mtu akutumie code kabla ya kukutana na mzigo.
5. **Tunza mzigo:** shughulikia kifurushi kwa uangalifu na usikifungue au kubadilisha yaliyomo.
6. **Sasisha hatua kwenye mfumo:** thibitisha kuchukua, kufika ofisini au kukabidhi kwa mpokeaji pale hatua hizo zinapotokea.
7. **Tatua changamoto mapema:** ukichelewa au ukashindwa kutekeleza kazi, tumia chaguo rasmi la kutoweza kufika na wasiliana na wahusika.

Usikubali code kwa simu kutoka kwa mtu usiyemwona, wala usiweke hatua kuwa imekamilika kabla haijatokea. Fuata maelekezo yanayoonekana kwenye dashibodi yako.',
      en: 'Good operating practices for a Kentexa Agent:

1. **Review before accepting:** check the locations, job details, and required steps. Accept only work you can complete.
2. **Keep your availability accurate:** make sure your starting point and online status reflect where you are and what you can handle.
3. **Communicate respectfully:** contact the sender or recipient when needed and give accurate updates about the job.
4. **Verify every handover:** use the official six-digit code at the relevant handover step. Never ask someone to send a code before you meet them and the parcel.
5. **Protect the parcel:** handle it carefully; do not open it or alter its contents.
6. **Update the system at the right time:** confirm pickup, office arrival, or recipient handover only when each event actually happens.
7. **Raise problems early:** if delayed or unable to complete a job, use the official Cannot Attend option and communicate with the relevant people.

Never accept a code over the phone from someone you have not met, and never mark a step complete before it happens. Follow the instructions displayed in your dashboard.',
      fr: 'Bonnes pratiques pour un agent Kentexa :

1. **Vérifiez avant d’accepter :** consultez les lieux, les détails et les étapes demandées. Acceptez uniquement une mission que vous pouvez effectuer.
2. **Gardez vos disponibilités exactes :** votre point de départ et votre statut en ligne doivent correspondre à votre situation réelle.
3. **Communiquez avec respect :** contactez l’expéditeur ou le destinataire si nécessaire et donnez des informations exactes.
4. **Vérifiez chaque remise :** utilisez le code officiel à six chiffres à l’étape prévue. Ne demandez jamais le code avant d’avoir rencontré la personne et le colis.
5. **Protégez le colis :** manipulez-le avec soin, sans l’ouvrir ni en modifier le contenu.
6. **Mettez le système à jour au bon moment :** confirmez l’enlèvement, l’arrivée au bureau ou la remise uniquement lorsque l’événement a réellement eu lieu.
7. **Signalez rapidement les difficultés :** en cas de retard ou d’empêchement, utilisez l’option officielle Je ne peux pas venir et informez les personnes concernées.

N’acceptez jamais un code par téléphone d’une personne que vous n’avez pas rencontrée et ne marquez jamais une étape comme terminée avant qu’elle ne le soit. Suivez les instructions affichées dans votre tableau de bord.',
    },
  },
  {
    key: 'super_agent_hub_operations',
    phrases: [
      'manage my kentexa parcel office', 'super agent hub management tips',
      'how to run a parcel hub', 'office parcel receiving procedures',
      'usimamizi wa ofisi ya kentexa', 'uendeshaji wa hub ya mizigo',
      'namna ya kupokea mizigo ofisini', 'kanuni za super agent',
      'gerer mon bureau kentexa', 'gestion point relais colis', 'procedures reception colis bureau',
    ],
    answers: {
      sw: 'Mambo ya msingi kwa uendeshaji mzuri wa Ofisi (Super Agent) ya Kentexa:

1. **Pokea mzigo kwa kufuata mfumo:** linganisha taarifa za mzigo na taarifa zinazoonekana kwenye dashibodi kabla ya kuthibitisha kupokea.
2. **Tunza kumbukumbu:** hifadhi na toa risiti kupitia mfumo pale inapohitajika; hakikisha taarifa za mzigo zinaweza kufuatiliwa.
3. **Panga uhifadhi salama:** weka mizigo katika eneo linalofaa, itenganishe kwa utaratibu na zuia watu wasiohusika kuifikia.
4. **Hamisha mzigo kwa usahihi:** ukituma mzigo ofisi nyingine, fuata hatua za uhamisho na thibitisha tukio husika kwenye mfumo.
5. **Kagua mpokeaji:** kabla ya kukabidhi, hakikisha mzigo sahihi upo mbele yako na fuata utaratibu wa code ya SMS ya tarakimu 6.
6. **Linda code:** usimkabidhi mtu mwingine code ya mpokeaji wala kuitoa kabla ya mzigo kuonekana na kukabidhiwa.
7. **Wasiliana kuhusu ucheleweshaji:** toa taarifa sahihi kwa wahusika na tumia hatua rasmi za mfumo.

Usithibitishe kupokea au kukabidhi mzigo ambao haupo ofisini au haujakabidhiwa. Tumia dashibodi na maelekezo ya sasa ya Kentexa kwa kila hatua.',
      en: 'Core practices for operating a Kentexa Office (Super Agent) well:

1. **Receive through the system:** compare the parcel details with the dashboard record before confirming receipt.
2. **Keep records:** retain and issue receipts through the system where required, so parcel movements remain traceable.
3. **Store parcels securely:** use an appropriate storage area, organise parcels clearly, and restrict access to authorised people.
4. **Forward parcels correctly:** when sending a parcel to another office, follow the transfer steps and record the event in the system.
5. **Verify the recipient:** before handover, make sure the correct parcel is physically present and follow the six-digit SMS handover process.
6. **Protect codes:** do not give a recipient’s code to another person or disclose it before the parcel is ready for handover.
7. **Communicate delays:** give accurate updates to the relevant people and use the official system steps.

Never confirm receipt or handover for a parcel that is not physically at the office or has not been handed over. Use the current Kentexa dashboard instructions for each step.',
      fr: 'Bonnes pratiques pour gérer un bureau Kentexa (Super Agent) :

1. **Enregistrez la réception dans le système :** comparez les informations du colis avec celles du tableau de bord avant de confirmer sa réception.
2. **Conservez les traces :** gardez et émettez les reçus via le système lorsque cela est demandé afin de pouvoir suivre les mouvements.
3. **Stockez les colis en sécurité :** utilisez un espace adapté, organisez les colis et limitez l’accès aux personnes autorisées.
4. **Transférez correctement les colis :** pour envoyer un colis vers un autre bureau, suivez les étapes de transfert et enregistrez l’événement.
5. **Vérifiez le destinataire :** avant la remise, assurez-vous que le bon colis est physiquement présent et suivez la procédure du code SMS à six chiffres.
6. **Protégez les codes :** ne transmettez pas le code du destinataire à une autre personne et ne le communiquez pas avant que le colis soit prêt à être remis.
7. **Signalez les retards :** informez correctement les personnes concernées et utilisez les étapes officielles du système.

Ne confirmez jamais la réception ou la remise d’un colis qui n’est pas physiquement au bureau ou qui n’a pas été remis. Suivez les instructions actuelles du tableau de bord Kentexa.',
    },
  },
  {
    key: 'carrier_reliable_transport',
    phrases: [
      'how to manage parcel transport routes', 'carrier best practices kentexa',
      'bus parcel transport operations', 'transport provider route reliability',
      'uendeshaji wa njia za mizigo', 'ushauri kwa msafirishaji wa kentexa',
      'kusimamia ratiba za kusafirisha mizigo', 'usalama wa mizigo kwenye basi',
      'bonnes pratiques transporteur colis', 'gerer les itineraires de transport colis',
      'fiabilite transporteur kentexa',
    ],
    answers: {
      sw: 'Miongozo ya msingi kwa Msafirishaji wa Kentexa:

1. **Weka njia na bei sahihi:** hakikisha njia kuu, aina ya gari, uwezo wa kubeba na bei unazoweka zinaendana na huduma unayotoa.
2. **Kagua mzigo kabla ya kupokea:** linganisha taarifa za mzigo na makubaliano ya usafirishaji, na fuata masharti ya vitu vinavyoruhusiwa.
3. **Panga nafasi ya mizigo:** usikubali mizigo inayozidi uwezo wa gari au kuhatarisha abiria na mizigo mingine.
4. **Linda mizigo:** hakikisha mizigo imepangwa na kufungwa kwa usalama wakati wa safari.
5. **Toa taarifa sahihi:** wasiliana na ofisi au wahusika kuhusu safari na mabadiliko yanayotokea; usitoe muda wa kufika ambao huwezi kuthibitisha.
6. **Thibitisha makabidhiano:** fuata hatua za mfumo wakati wa kupokea na kupeleka mzigo kwenye ofisi inayohusika.
7. **Sasisha huduma:** badilisha njia, bei au uwezo pale vinapobadilika ili taarifa zinazoonekana kwa wateja ziwe sahihi.

Usichukue mzigo usioruhusiwa au unaozidi uwezo wako. Bei na muda wa safari hutegemea taarifa halisi za njia na huduma yako; usibuni makadirio.',
      en: 'Core guidance for a Kentexa Carrier:

1. **Keep routes and prices accurate:** make sure your main routes, vehicle type, carrying capacity, and listed prices reflect the service you actually provide.
2. **Check parcels before accepting:** compare parcel details with the transport arrangement and follow the applicable rules for permitted items.
3. **Manage capacity:** do not accept loads beyond the vehicle’s capacity or loads that put passengers or other parcels at risk.
4. **Secure the cargo:** arrange and secure parcels safely for the journey.
5. **Communicate accurately:** keep the relevant office or people informed about the trip and changes; do not promise an arrival time you cannot verify.
6. **Record handovers:** follow the system steps when receiving and delivering parcels to the relevant office.
7. **Keep your service updated:** change routes, prices, or capacity when they change so customers see accurate information.

Do not carry prohibited items or accept loads beyond your capacity. Prices and journey times depend on the actual route and service; never invent estimates.',
      fr: 'Conseils essentiels pour un transporteur Kentexa :

1. **Gardez les itinéraires et tarifs exacts :** vos itinéraires, le type de véhicule, la capacité et les prix affichés doivent correspondre au service réel.
2. **Vérifiez les colis avant acceptation :** comparez les détails du colis avec l’accord de transport et respectez les règles applicables aux articles autorisés.
3. **Gérez la capacité :** n’acceptez pas une charge supérieure à la capacité du véhicule ni une charge qui met en danger les passagers ou d’autres colis.
4. **Sécurisez le chargement :** rangez et fixez les colis de manière sûre pendant le trajet.
5. **Communiquez avec précision :** informez le bureau ou les personnes concernées du trajet et des changements ; ne promettez pas une heure d’arrivée non vérifiée.
6. **Enregistrez les remises :** suivez les étapes du système lors de la réception et de la livraison au bureau concerné.
7. **Actualisez votre service :** modifiez les itinéraires, tarifs ou capacités lorsqu’ils changent afin que les clients voient des informations exactes.

Ne transportez pas d’articles interdits et n’acceptez pas une charge supérieure à votre capacité. Les prix et durées dépendent de l’itinéraire et du service réels ; n’inventez jamais d’estimations.',
    },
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
  return LESSONS.map((lesson) => ({ key: lesson.key, examples: lesson.phrases.slice(0, 3) }));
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
