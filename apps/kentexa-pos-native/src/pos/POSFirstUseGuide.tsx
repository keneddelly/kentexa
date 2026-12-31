import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { PosLanguage } from "../i18n/posTranslations";

type GuideItem = { title: string; body: string };

const GUIDE: Record<PosLanguage, { heading: string; intro: string; items: GuideItem[]; tipTitle: string; tip: string }> = {
  en: {
    heading: "First-time POS guide",
    intro: "Follow these steps to set up your till and make your first sale.",
    items: [
      { title: "1. Sign in and choose your language", body: "Sign in with the same Kentexa account you use for your business. Choose English, Kiswahili or French from the language buttons. If POS access is denied, ask the business owner to enable your POS role." },
      { title: "2. Select and verify the cashier", body: "Open the cashier area when prompted. Select the person who is operating this till and verify using that cashier's own 4-digit PIN. Each cashier must set their own PIN; do not share PINs." },
      { title: "3. Open the shift", body: "Go to Shift, enter the actual opening cash float in TZS, then tap Open shift. The float is the cash already placed in the drawer before sales begin. Do not enter expected sales as the float." },
      { title: "4. Add or find products", body: "Open Products. Search by product name, SKU or barcode, or add a new product. Enter its name, selling price and opening stock. Cost price, SKU, barcode and weight are optional." },
      { title: "5. Choose where the product is available", body: "Leave Marketplace publishing off for stock that should only be sold in your physical shop. Turn it on to publish online. For an online listing, add product photos and wait for Kentexa's AI category suggestion before saving. Kentexa's existing category, location and logistics services are used; delivery charges are calculated by Kentexa Logistics at checkout." },
      { title: "6. Make a sale", body: "Open Products, search or scan a barcode, then tap each item to add it to the cart. Open Cart/Sales, review quantities and total, choose the sale type and payment method, enter the amount received and complete the sale. For credit or cash-on-delivery, enter the customer's name and phone number." },
      { title: "7. Print or share the receipt", body: "After Kentexa accepts the sale, open the receipt to print it or share the PDF where those actions are available. If a sale is saved for retry or marked rejected, review its status before creating another sale." },
      { title: "8. Close the shift", body: "At the end of the cashier's work period, open Shift, count the cash physically in the drawer and enter the counted amount. Review the displayed figures, then tap Close shift. Do not close the shift before the cash count is complete." },
      { title: "9. Review sales and reports", body: "Use Reports or Sales History to review recent transactions and receipts. Use the figures shown in POS as operational summaries; consult your full business accounting records for complete period accounts." }
    ],
    tipTitle: "Important",
    tip: "Keep the device secure, never share cashier PINs, and check the selected business and cashier before recording transactions. If something looks wrong, stop and ask the business owner or manager before retrying a payment."
  },
  sw: {
    heading: "Mwongozo wa kuanza kutumia POS",
    intro: "Fuata hatua hizi kuandaa mfumo wa mauzo na kufanya mauzo yako ya kwanza.",
    items: [
      { title: "1. Ingia na uchague lugha", body: "Ingia kwa akaunti ileile ya Kentexa unayotumia kwenye biashara yako. Chagua Kiswahili, English au Français kwenye vitufe vya lugha. Ukikosa ruhusa ya POS, mwombe mmiliki wa biashara akupe ruhusa ya kutumia POS." },
      { title: "2. Chagua na thibitisha mhudumu", body: "Unapoombwa, fungua sehemu ya mhudumu. Chagua mtu anayehudumia mashine hii na uthibitishe kwa PIN yake binafsi ya tarakimu 4. Kila mhudumu atumie PIN yake; msishirikishane PIN." },
      { title: "3. Fungua zamu", body: "Nenda kwenye Zamu, weka kiasi halisi cha fedha za kuanzia kilichopo kwenye droo (TZS), kisha gusa Fungua zamu. Hiki ni kiasi kilichopo kabla ya mauzo kuanza, si makadirio ya mauzo." },
      { title: "4. Ongeza au tafuta bidhaa", body: "Fungua Bidhaa. Tafuta kwa jina, SKU au barcode, au ongeza bidhaa mpya. Weka jina, bei ya kuuza na idadi ya kuanzia stoo. Bei ya kununua, SKU, barcode na uzito ni hiari." },
      { title: "5. Chagua bidhaa ionekane wapi", body: "Acha uchapishaji wa Marketplace umezimwa ikiwa bidhaa inauzwa dukani tu. Washa ili kuiweka sokoni mtandaoni. Kwa bidhaa ya mtandaoni, ongeza picha na subiri pendekezo la kundi la bidhaa kutoka AI ya Kentexa kabla ya kuhifadhi. Mfumo hutumia huduma zilizopo za makundi, maeneo na usafirishaji za Kentexa; gharama ya usafirishaji huhesabiwa na Kentexa Logistics wakati wa malipo." },
      { title: "6. Fanya mauzo", body: "Fungua Bidhaa, tafuta bidhaa au soma barcode, kisha gusa bidhaa ili kuiweka kwenye kikapu. Fungua Kikapu/Mauzo, kagua idadi na jumla, chagua aina ya mauzo na njia ya malipo, weka kiasi kilichopokelewa na kamilisha mauzo. Kwa mauzo ya deni au lipa ukipokea, weka jina na simu ya mteja." },
      { title: "7. Chapisha au shiriki risiti", body: "Baada ya Kentexa kukubali mauzo, fungua risiti ili kuichapisha au kushiriki PDF pale huduma hizo zinapopatikana. Mauzo yakihifadhiwa kwa ajili ya kujaribu tena au yakikataliwa, kagua hali yake kabla ya kuanzisha mauzo mengine." },
      { title: "8. Funga zamu", body: "Mwisho wa muda wa kazi wa mhudumu, fungua Zamu, hesabu fedha halisi zilizopo kwenye droo na weka kiasi kilichohesabiwa. Kagua takwimu zinazoonyeshwa kisha gusa Funga zamu. Usifunge zamu kabla ya kuhesabu fedha." },
      { title: "9. Kagua mauzo na ripoti", body: "Tumia Ripoti au Historia ya Mauzo kukagua miamala ya karibuni na risiti. Takwimu za POS ni muhtasari wa uendeshaji; tumia kumbukumbu kamili za uhasibu wa biashara kwa hesabu za kipindi kizima." }
    ],
    tipTitle: "Muhimu",
    tip: "Linda kifaa, usimpe mtu PIN ya mhudumu, na hakikisha umechagua biashara na mhudumu sahihi kabla ya kurekodi muamala. Ukiona jambo lisilo sahihi, simama na muulize mmiliki au meneja kabla ya kujaribu malipo tena."
  },
  fr: {
    heading: "Guide de première utilisation du POS",
    intro: "Suivez ces étapes pour configurer votre caisse et effectuer votre première vente.",
    items: [
      { title: "1. Connectez-vous et choisissez la langue", body: "Connectez-vous avec le même compte Kentexa que celui utilisé pour votre entreprise. Choisissez English, Kiswahili ou Français. Si l'accès POS est refusé, demandez au propriétaire d'activer votre rôle POS." },
      { title: "2. Sélectionnez et vérifiez le caissier", body: "Lorsque cela est demandé, ouvrez la section du caissier. Sélectionnez la personne qui utilise cette caisse et vérifiez son propre code PIN à 4 chiffres. Chaque caissier doit avoir son propre PIN ; ne partagez pas les PIN." },
      { title: "3. Ouvrez la session", body: "Allez dans Session, saisissez le montant réel de la caisse au démarrage en TZS, puis appuyez sur Ouvrir la session. Il s'agit de l'argent déjà présent dans le tiroir avant les ventes, et non d'une estimation des ventes." },
      { title: "4. Ajoutez ou recherchez des produits", body: "Ouvrez Produits. Recherchez par nom, SKU ou code-barres, ou ajoutez un produit. Saisissez son nom, son prix de vente et le stock initial. Le prix de revient, le SKU, le code-barres et le poids sont facultatifs." },
      { title: "5. Choisissez la disponibilité du produit", body: "Laissez la publication Marketplace désactivée pour les produits vendus uniquement dans votre magasin. Activez-la pour publier en ligne. Pour une annonce en ligne, ajoutez des photos et attendez la suggestion de catégorie IA de Kentexa avant l'enregistrement. Les services existants de catégories, localisation et logistique de Kentexa sont utilisés ; les frais de livraison sont calculés par Kentexa Logistics au paiement." },
      { title: "6. Effectuez une vente", body: "Ouvrez Produits, recherchez un article ou scannez son code-barres, puis touchez-le pour l'ajouter au panier. Ouvrez Panier/Ventes, vérifiez les quantités et le total, choisissez le type de vente et le moyen de paiement, saisissez le montant reçu et finalisez la vente. Pour une vente à crédit ou paiement à la livraison, saisissez le nom et le téléphone du client." },
      { title: "7. Imprimez ou partagez le reçu", body: "Après acceptation de la vente par Kentexa, ouvrez le reçu pour l'imprimer ou partager le PDF lorsque ces options sont disponibles. Si une vente est enregistrée pour une nouvelle tentative ou rejetée, vérifiez son statut avant d'en créer une autre." },
      { title: "8. Fermez la session", body: "À la fin du service du caissier, ouvrez Session, comptez l'argent réellement présent dans le tiroir et saisissez le montant compté. Vérifiez les chiffres affichés, puis appuyez sur Fermer la session. Ne fermez pas avant d'avoir terminé le comptage." },
      { title: "9. Consultez les ventes et rapports", body: "Utilisez Rapports ou Historique des ventes pour consulter les transactions récentes et les reçus. Les chiffres du POS sont des résumés opérationnels ; consultez les registres comptables complets de l'entreprise pour les comptes de toute une période." }
    ],
    tipTitle: "Important",
    tip: "Protégez l'appareil, ne partagez jamais les PIN des caissiers et vérifiez l'entreprise et le caissier sélectionnés avant d'enregistrer une transaction. En cas d'anomalie, arrêtez-vous et demandez au propriétaire ou au responsable avant de réessayer un paiement."
  }
};

export function POSFirstUseGuide({ language }: { language: PosLanguage }) {
  const [expanded, setExpanded] = useState<number | null>(0);
  const guide = GUIDE[language];
  return <View style={styles.card}>
    <Text style={styles.heading}>{guide.heading}</Text>
    <Text style={styles.intro}>{guide.intro}</Text>
    {guide.items.map((item, index) => <View key={item.title} style={styles.item}>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: expanded === index }} onPress={() => setExpanded(expanded === index ? null : index)} style={styles.itemButton}>
        <Text style={styles.itemTitle}>{item.title}</Text>
        <Text style={styles.chevron}>{expanded === index ? "−" : "+"}</Text>
      </TouchableOpacity>
      {expanded === index ? <Text style={styles.body}>{item.body}</Text> : null}
    </View>)}
    <View style={styles.tip}>
      <Text style={styles.tipTitle}>{guide.tipTitle}</Text>
      <Text style={styles.body}>{guide.tip}</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { marginTop: 18, padding: 15, backgroundColor: "#ffffff", borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 15 },
  heading: { color: "#101828", fontSize: 18, fontWeight: "900" },
  intro: { color: "#667085", fontSize: 13, lineHeight: 19, marginTop: 6, marginBottom: 8 },
  item: { borderTopWidth: 1, borderTopColor: "#edf0f4" },
  itemButton: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  itemTitle: { flex: 1, color: "#182230", fontSize: 14, fontWeight: "800" },
  chevron: { color: "#1769e0", fontSize: 22, fontWeight: "700", paddingHorizontal: 5 },
  body: { color: "#475467", fontSize: 13, lineHeight: 20, paddingBottom: 13 },
  tip: { backgroundColor: "#f4f7fb", borderRadius: 11, padding: 12, marginTop: 12 },
  tipTitle: { color: "#182230", fontSize: 13, fontWeight: "900", marginBottom: 5 }
});
