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
    key: 'social_features_overview',
    phrases: [
      'kentexa social features', 'social features on kentexa', 'what social features does kentexa have',
      'what can i do socially on kentexa', 'explain kentexa social features', 'how do i use kentexa social features',
      'sehemu za kijamii kentexa', 'vipengele vya kijamii', 'social za kentexa', 'naweza kufanya nini kijamii',
      'nataka kujua social features', 'nieleze kuhusu social features', 'fonctionnalites sociales kentexa',
      'reseau social kentexa', 'que peut on faire sur kentexa',
    ],
    answers: {
      sw: 'Kentexa ina sehemu kadhaa za kijamii:\\n1. Mwanzo (Home): angalia machapisho na mijadala, kisha unaweza kupenda, kutoa maoni au kushiriki post.\\n2. Moments: weka picha au video fupi na tazama Moments za wengine.\\n3. Fuata: fuatilia watu au biashara ili kuona machapisho yao Mwanzo.\\n4. Jumuiya: jiunge na makundi yanayohusu mada unazopenda, shiriki mijadala au fungua jumuiya ikiwa chaguo hilo linapatikana.\\n5. Live: shiriki mijadala ya moja kwa moja pale inapopatikana.\\nUnaweza kuanza kwa kufungua Mwanzo na kuchagua sehemu unayotaka kutumia.',
      en: 'Kentexa has several social features:\\n1. Home: discover posts and discussions, then like, comment on, or share posts.\\n2. Moments: publish photos or short videos and view other people’s Moments.\\n3. Follow: follow people or businesses to see their posts in Home.\\n4. Communities: join groups around topics you care about, take part in discussions, or create a community where that option is available.\\n5. Live: take part in live discussions when they are available.\\nYou can start by opening Home and choosing the area you want to explore.',
      fr: 'Kentexa propose plusieurs fonctions sociales :\\n1. Accueil : découvrez les publications et les discussions, puis aimez, commentez ou partagez.\\n2. Moments : publiez des photos ou de courtes vidéos et consultez les Moments des autres.\\n3. Suivre : suivez des personnes ou des entreprises pour voir leurs publications dans Accueil.\\n4. Communautés : rejoignez des groupes autour de vos centres d’intérêt, participez aux discussions ou créez une communauté lorsque cette option est disponible.\\n5. Live : participez aux discussions en direct lorsqu’elles sont disponibles.\\nCommencez par ouvrir Accueil et choisissez la rubrique à découvrir.',
    },
    actionPage: 'Home',
    labels: { sw: 'Fungua Mwanzo', en: 'Open Home', fr: 'Ouvrir Accueil' },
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
      'how do i pay', 'payment methods', 'pay for my order', 'is payment safe', 'where do i pay',
      'payment failed', 'my payment is pending', 'lipa vipi', 'nalipaje', 'njia za malipo',
      'malipo ya oda', 'malipo yameshindikana', 'nimekwama kulipa', 'comment payer',
      'moyens de paiement', 'mon paiement a echoue',
    ],
    answers: {
      sw: 'Kulipa oda: tumia njia za malipo zinazoonyeshwa kwenye Checkout au ndani ya oda yako. Njia zinazopatikana hutegemea bidhaa na eneo. Baada ya kulipa, rudi kwenye Oda Zangu uangalie hali ya malipo. Usitume pesa kwa namba binafsi ambayo haijaonyeshwa na hatua rasmi ya oda, na usishiriki PIN au code za siri.',
      en: 'To pay for an order, use the payment methods shown at Checkout or inside your order. Available methods depend on the product and location. After paying, return to My Orders to check the payment status. Do not send money to a personal number that is not shown in the official order flow, and never share your PIN or private codes.',
      fr: 'Pour payer une commande, utilisez les moyens de paiement affichés au moment du paiement ou dans votre commande. Les options dépendent du produit et du lieu. Après le paiement, revenez à Mes commandes pour vérifier son statut. N’envoyez pas d’argent à un numéro personnel qui ne figure pas dans le parcours officiel et ne partagez jamais votre code PIN.',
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
