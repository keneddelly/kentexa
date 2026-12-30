import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { PosLanguage } from "../i18n/posTranslations";

type Screen = "home" | "products" | "cart" | "shift" | "reports" | "more";
type Step = { title: string; body: string; touch: string; screen: Screen };

const UI_TEXT: Record<PosLanguage, { skipTour: string; touchLabel: string; skip: string; next: string; finish: string }> = {
  en: { skipTour: "Skip tour", touchLabel: "WHERE TO TOUCH", skip: "Skip", next: "Next", finish: "Finish" },
  sw: { skipTour: "Ruka mwongozo", touchLabel: "SEHEMU YA KUGUSA", skip: "Ruka", next: "Endelea", finish: "Maliza" },
  fr: { skipTour: "Ignorer la visite", touchLabel: "OÙ APPUYER", skip: "Ignorer", next: "Suivant", finish: "Terminer" }
};

const STEPS: Record<PosLanguage, Step[]> = {
  en: [
    { title: "Welcome to Kentexa POS", body: "This quick tour shows you the main places to touch. You can skip it now and open the full guide later from More.", touch: "Start from the Home screen.", screen: "home" },
    { title: "Start a sale or manage products", body: "Touch Products at the bottom to find items, scan a barcode or add a new product. You can also use the New sale shortcut on Home.", touch: "Touch Products.", screen: "products" },
    { title: "Add a product", body: "On the Products screen, use Add product to register an item. Enter its name, selling price and opening stock. Add a photo if you are publishing it online.", touch: "Touch Add product on the Products screen.", screen: "products" },
    { title: "Review the basket", body: "After choosing products, touch Sales at the bottom to open the cart. Check quantities, total, sale type and payment method before completing the sale.", touch: "Touch Sales to review a transaction.", screen: "cart" },
    { title: "Open and close your shift", body: "Touch Shift from More or the shift shortcut. Open your shift with the actual starting cash float. At closing, count the drawer and enter the counted cash before closing.", touch: "Touch More, then Shift.", screen: "shift" },
    { title: "Check your sales", body: "Touch Reports to view recent POS transactions and open receipts. Check a saved or rejected sale before retrying it; do not create a duplicate sale.", touch: "Touch Reports.", screen: "reports" },
    { title: "More tools and the full manual", body: "More contains business tools, language settings, sign out and the detailed first-use manual. You can return here whenever you need help.", touch: "Touch More.", screen: "more" }
  ],
  sw: [
    { title: "Karibu Kentexa POS", body: "Mwongozo huu mfupi unakuonyesha sehemu muhimu za kugusa. Unaweza kuruka sasa na kufungua mwongozo kamili baadaye kupitia Zaidi.", touch: "Anza kwenye ukurasa wa Mwanzo.", screen: "home" },
    { title: "Anza mauzo au simamia bidhaa", body: "Gusa Bidhaa chini ili kutafuta bidhaa, kusoma barcode au kuongeza bidhaa mpya. Unaweza pia kutumia kitufe cha Mauzo mapya kwenye Mwanzo.", touch: "Gusa Bidhaa.", screen: "products" },
    { title: "Ongeza bidhaa", body: "Kwenye ukurasa wa Bidhaa, tumia Ongeza bidhaa kusajili bidhaa. Weka jina, bei ya kuuza na idadi ya kuanzia stoo. Ongeza picha ikiwa unaiweka mtandaoni.", touch: "Gusa Ongeza bidhaa kwenye Bidhaa.", screen: "products" },
    { title: "Kagua kikapu", body: "Baada ya kuchagua bidhaa, gusa Mauzo chini ili kufungua kikapu. Kagua idadi, jumla, aina ya mauzo na njia ya malipo kabla ya kukamilisha.", touch: "Gusa Mauzo kukagua muamala.", screen: "cart" },
    { title: "Fungua na funga zamu", body: "Gusa Zamu kupitia Zaidi au njia ya mkato ya zamu. Fungua zamu kwa fedha halisi za kuanzia. Unapofunga, hesabu fedha za droo na weka kiasi kilichohesabiwa.", touch: "Gusa Zaidi, kisha Zamu.", screen: "shift" },
    { title: "Kagua mauzo yako", body: "Gusa Ripoti kuona miamala ya POS ya karibuni na kufungua risiti. Kagua mauzo yaliyohifadhiwa au yaliyokataliwa kabla ya kujaribu tena ili kuepuka mauzo kujirudia.", touch: "Gusa Ripoti.", screen: "reports" },
    { title: "Zana zaidi na mwongozo kamili", body: "Sehemu ya Zaidi ina zana za biashara, mipangilio ya lugha, kutoka kwenye akaunti na mwongozo kamili. Unaweza kurudi hapa unapohitaji msaada.", touch: "Gusa Zaidi.", screen: "more" }
  ],
  fr: [
    { title: "Bienvenue dans Kentexa POS", body: "Cette visite rapide vous montre les principaux boutons. Vous pouvez l'ignorer et retrouver le guide complet plus tard dans Plus.", touch: "Commencez sur l'écran Accueil.", screen: "home" },
    { title: "Commencer une vente ou gérer les produits", body: "Touchez Produits en bas pour rechercher un article, scanner un code-barres ou ajouter un produit. Vous pouvez aussi utiliser le raccourci Nouvelle vente sur Accueil.", touch: "Touchez Produits.", screen: "products" },
    { title: "Ajouter un produit", body: "Sur l'écran Produits, utilisez Ajouter un produit. Saisissez son nom, son prix de vente et le stock initial. Ajoutez une photo pour une publication en ligne.", touch: "Touchez Ajouter un produit dans Produits.", screen: "products" },
    { title: "Vérifier le panier", body: "Après avoir choisi les produits, touchez Ventes en bas pour ouvrir le panier. Vérifiez les quantités, le total, le type de vente et le paiement.", touch: "Touchez Ventes pour vérifier le panier.", screen: "cart" },
    { title: "Ouvrir et fermer la session", body: "Touchez Session depuis Plus ou le raccourci de session. Ouvrez avec le fonds de caisse réel. À la fermeture, comptez l'argent du tiroir et saisissez le montant.", touch: "Touchez Plus, puis Session.", screen: "shift" },
    { title: "Consulter les ventes", body: "Touchez Rapports pour consulter les transactions récentes et les reçus. Vérifiez une vente enregistrée ou rejetée avant de réessayer afin d'éviter un doublon.", touch: "Touchez Rapports.", screen: "reports" },
    { title: "Autres outils et guide complet", body: "Plus contient les outils de l'entreprise, les langues, la déconnexion et le guide détaillé. Vous pourrez revenir ici à tout moment.", touch: "Touchez Plus.", screen: "more" }
  ]
};

export function POSFirstRunTour({ language, onNavigate, onFinish }: { language: PosLanguage; onNavigate: (screen: Screen) => void; onFinish: () => void }) {
  const [index, setIndex] = useState(0);
  const steps = STEPS[language];
  const step = steps[index];
  const next = () => {
    onNavigate(step.screen);
    if (index === steps.length - 1) onFinish();
    else setIndex(index + 1);
  };
  return <View style={styles.overlay}>
    <View style={styles.scrim} />
    <View style={styles.panel}>
      <View style={styles.topLine}>
        <Text style={styles.eyebrow}>KENTEXA POS · {index + 1}/{steps.length}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={onFinish}><Text style={styles.skip}>{labels.skipTour}</Text></TouchableOpacity>
      </View>
      <View style={styles.progress}>{steps.map((_, i) => <View key={i} style={[styles.progressPart, i <= index && styles.progressActive]} />)}</View>
      <Text style={styles.title}>{step.title}</Text>
      <Text style={styles.body}>{step.body}</Text>
      <View style={styles.touchBox}>
        <Text style={styles.touchLabel}>{labels.touchLabel}</Text>
        <Text style={styles.touchText}>{step.touch}</Text>
      </View>
      <View style={styles.actions}>
        <TouchableOpacity accessibilityRole="button" onPress={onFinish} style={styles.skipButton}><Text style={styles.skipButtonText}>{labels.skip}</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" onPress={next} style={styles.nextButton}><Text style={styles.nextText}>{index === steps.length - 1 ? labels.finish : labels.next}</Text></TouchableOpacity>
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 1000, justifyContent: "flex-end" },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(10,18,32,0.62)" },
  panel: { backgroundColor: "#ffffff", margin: 14, marginBottom: 18, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: "#e6ebf2", elevation: 20 },
  topLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  eyebrow: { color: "#1769e0", fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  skip: { color: "#667085", fontSize: 13, fontWeight: "700", padding: 5 },
  progress: { flexDirection: "row", gap: 4, marginTop: 14, marginBottom: 18 },
  progressPart: { flex: 1, height: 4, borderRadius: 4, backgroundColor: "#e6ebf2" },
  progressActive: { backgroundColor: "#1769e0" },
  title: { color: "#101828", fontSize: 21, lineHeight: 27, fontWeight: "900" },
  body: { color: "#526174", fontSize: 14, lineHeight: 21, marginTop: 9 },
  touchBox: { backgroundColor: "#edf4ff", borderRadius: 12, padding: 13, marginTop: 17 },
  touchLabel: { color: "#1769e0", fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  touchText: { color: "#183b70", fontSize: 14, lineHeight: 20, fontWeight: "800", marginTop: 5 },
  actions: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 10, marginTop: 18 },
  skipButton: { minHeight: 46, justifyContent: "center", paddingHorizontal: 18 },
  skipButtonText: { color: "#667085", fontSize: 14, fontWeight: "800" },
  nextButton: { minWidth: 110, minHeight: 46, borderRadius: 12, backgroundColor: "#1769e0", alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  nextText: { color: "#ffffff", fontSize: 15, fontWeight: "900" }
});
