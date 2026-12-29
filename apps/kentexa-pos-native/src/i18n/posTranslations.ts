export type PosLanguage = "en" | "sw" | "fr";

export const POS_TRANSLATIONS = {
  en: {
    language: "Language", home: "Home", sales: "Sales", products: "Products", reports: "Reports", more: "More",
    newSale: "New sale", salesHistory: "Sales history", signIn: "Sign in", signOut: "Sign out",
    phoneOrEmail: "Phone number or email", password: "Password", createAccount: "Create a Kentexa account",
    newToKentexa: "New to Kentexa?", createAccountNote: "Create your account on Kentexa, then return here and sign in with the same details.",
    posReady: "POS ready.", checkingAccess: "Checking POS access…", checkingAccessBody: "Kentexa is verifying this account’s business and till permissions.",
    noPosAccess: "POS access is not enabled", noPosAccessBody: "Your account is signed in, but it does not have permission to use a business till. Ask the business owner to grant POS access, or complete the seller/business setup.",
    openKentexa: "Open Kentexa", cannotVerify: "Can’t verify POS access", offlineBody: "Your account is still signed in. Connect to the internet and try again before opening the till.",
    retry: "Retry", signedIn: "Signed in", secureSession: "Secure native app · Credentials stay on this device",
    searchProducts: "Search products", cart: "Cart", checkout: "Checkout", total: "Total", completeSale: "Complete sale",
    shift: "Shift", reportsTitle: "Reports", settings: "Settings",
  },
  sw: {
    language: "Lugha", home: "Mwanzo", sales: "Mauzo", products: "Bidhaa", reports: "Ripoti", more: "Zaidi",
    newSale: "Mauzo mapya", salesHistory: "Historia ya mauzo", signIn: "Ingia", signOut: "Toka",
    phoneOrEmail: "Namba ya simu au barua pepe", password: "Nenosiri", createAccount: "Fungua akaunti ya Kentexa",
    newToKentexa: "Hujajiunga na Kentexa?", createAccountNote: "Fungua akaunti yako Kentexa, kisha rudi hapa na uingie kwa taarifa hizohizo.",
    posReady: "POS iko tayari.", checkingAccess: "Inakagua ruhusa za POS…", checkingAccessBody: "Kentexa inathibitisha biashara na ruhusa za kutumia mfumo huu wa mauzo.",
    noPosAccess: "Ruhusa za POS hazijawezeshwa", noPosAccessBody: "Umeingia kwenye akaunti, lakini huna ruhusa ya kutumia POS ya biashara. Mwombe mmiliki wa biashara akupe ruhusa au kamilisha usajili wa biashara/muuzaji.",
    openKentexa: "Fungua Kentexa", cannotVerify: "Imeshindikana kuthibitisha ruhusa za POS", offlineBody: "Bado umeingia kwenye akaunti. Unganisha intaneti kisha ujaribu tena kabla ya kufungua POS.",
    retry: "Jaribu tena", signedIn: "Umeingia", secureSession: "Programu salama · Taarifa za kuingia zinabaki kwenye kifaa hiki",
    searchProducts: "Tafuta bidhaa", cart: "Kikapu", checkout: "Lipa", total: "Jumla", completeSale: "Kamilisha mauzo",
    shift: "Zamu", reportsTitle: "Ripoti", settings: "Mipangilio",
  },
  fr: {
    language: "Langue", home: "Accueil", sales: "Ventes", products: "Produits", reports: "Rapports", more: "Plus",
    newSale: "Nouvelle vente", salesHistory: "Historique des ventes", signIn: "Se connecter", signOut: "Se déconnecter",
    phoneOrEmail: "Numéro de téléphone ou e-mail", password: "Mot de passe", createAccount: "Créer un compte Kentexa",
    newToKentexa: "Nouveau sur Kentexa ?", createAccountNote: "Créez votre compte sur Kentexa, puis revenez ici pour vous connecter avec les mêmes identifiants.",
    posReady: "POS prêt.", checkingAccess: "Vérification de l’accès POS…", checkingAccessBody: "Kentexa vérifie les autorisations de cette entreprise et de ce point de vente.",
    noPosAccess: "Accès POS non activé", noPosAccessBody: "Votre compte est connecté, mais il n’est pas autorisé à utiliser le point de vente. Demandez au propriétaire de l’entreprise de vous accorder l’accès ou terminez la configuration vendeur/entreprise.",
    openKentexa: "Ouvrir Kentexa", cannotVerify: "Impossible de vérifier l’accès POS", offlineBody: "Votre compte est toujours connecté. Connectez-vous à Internet et réessayez avant d’ouvrir le point de vente.",
    retry: "Réessayer", signedIn: "Connecté", secureSession: "Application native sécurisée · Identifiants conservés sur cet appareil",
    searchProducts: "Rechercher des produits", cart: "Panier", checkout: "Paiement", total: "Total", completeSale: "Finaliser la vente",
    shift: "Service", reportsTitle: "Rapports", settings: "Paramètres",
  },
} as const;

export function translate(language: PosLanguage, key: keyof typeof POS_TRANSLATIONS.en): string {
  return POS_TRANSLATIONS[language][key] || POS_TRANSLATIONS.en[key];
}

export const POS_LANGUAGE_OPTIONS: { value: PosLanguage; label: string }[] = [
  { value: "en", label: "English" },
  { value: "sw", label: "Kiswahili" },
  { value: "fr", label: "Français" },
];
