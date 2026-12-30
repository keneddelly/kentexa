import React, { useState } from "react";
import { Modal, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { nativeApi } from "../auth/nativeApi";
import type { PosLanguage } from "../i18n/posTranslations";

type InviteResult = { link?: string; message?: string; hasAccount?: boolean };

const copy = {
  en: { title: "Add cashier", intro: "Invite an employee to this business. They must accept the Kentexa invitation before they can use the till.", name: "Employee name", phone: "Phone number", send: "Create invitation", close: "Close", share: "Share invitation", pending: "Invitation created. Share the link with the employee so they can accept it.", account: "This phone is linked to a Kentexa account. The employee will receive an in-app invitation.", failed: "Could not create invitation. Check your team-management permission and try again.", required: "Enter the employee name and phone number." },
  sw: { title: "Ongeza cashier", intro: "Mwalike mfanyakazi kwenye biashara hii. Lazima akubali mwaliko wa Kentexa kabla ya kutumia POS.", name: "Jina la mfanyakazi", phone: "Namba ya simu", send: "Tuma mwaliko", close: "Funga", share: "Shiriki mwaliko", pending: "Mwaliko umetengenezwa. Shiriki kiungo na mfanyakazi ili akubali.", account: "Namba hii ina akaunti ya Kentexa. Mfanyakazi atapokea mwaliko ndani ya app.", failed: "Imeshindikana kutengeneza mwaliko. Hakikisha una ruhusa ya kusimamia timu.", required: "Weka jina na namba ya simu ya mfanyakazi." },
  fr: { title: "Ajouter un caissier", intro: "Invitez un employé dans cette entreprise. Il doit accepter l'invitation Kentexa avant d'utiliser la caisse.", name: "Nom de l'employé", phone: "Numéro de téléphone", send: "Créer l'invitation", close: "Fermer", share: "Partager l'invitation", pending: "Invitation créée. Partagez le lien pour que l'employé puisse l'accepter.", account: "Ce numéro est associé à un compte Kentexa. L'employé recevra une invitation dans l'application.", failed: "Impossible de créer l'invitation. Vérifiez votre autorisation de gestion d'équipe.", required: "Saisissez le nom et le numéro de téléphone de l'employé." },
};

export function CashierManagement({ visible, profileId, language, onClose }: { visible: boolean; profileId: number | null | undefined; language: PosLanguage; onClose: () => void }) {
  const t = copy[language];
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<InviteResult | null>(null);

  const invite = async () => {
    if (!name.trim() || !phone.trim()) { setError(t.required); return; }
    if (!profileId) { setError(t.failed); return; }
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await nativeApi.post<InviteResult>(`/profiles/${profileId}/members/invite`, {
        name: name.trim() || undefined,
        phone: phone.trim(),
        role: "sales",
        permissions: { canOperatePOS: true },
      });
      setResult(response);
    } catch { setError(t.failed); }
    finally { setBusy(false); }
  };

  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={styles.backdrop}><View style={styles.sheet}>
      <Text style={styles.title}>{t.title}</Text>
      <Text style={styles.intro}>{t.intro}</Text>
      <TextInput value={name} onChangeText={setName} placeholder={t.name} placeholderTextColor="#98a2b3" style={styles.input} />
      <TextInput value={phone} onChangeText={setPhone} placeholder={t.phone} placeholderTextColor="#98a2b3" keyboardType="phone-pad" autoComplete="tel" style={styles.input} />
      {!!error && <Text style={styles.error}>{error}</Text>}
      {result ? <View style={styles.result}><Text style={styles.resultText}>{result.hasAccount ? t.account : t.pending}</Text>
        {!!result.link && <TouchableOpacity style={styles.share} onPress={() => Share.share({ message: result.message ? result.message + "\n" + result.link : result.link || "" })}><Text style={styles.shareText}>{t.share}</Text></TouchableOpacity>}
      </View> : <TouchableOpacity disabled={busy} style={[styles.primary, busy && styles.disabled]} onPress={invite}><Text style={styles.primaryText}>{busy ? "…" : t.send}</Text></TouchableOpacity>}
      <TouchableOpacity style={styles.close} onPress={() => { setName(""); setPhone(""); setResult(null); setError(""); onClose(); }}><Text style={styles.closeText}>{t.close}</Text></TouchableOpacity>
    </View></View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "#10182899", justifyContent: "flex-end" },
  sheet: { backgroundColor: "#fff", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 30 },
  title: { fontSize: 23, fontWeight: "900", color: "#101828" },
  intro: { fontSize: 14, lineHeight: 20, color: "#667085", marginTop: 8, marginBottom: 12 },
  input: { minHeight: 50, borderWidth: 1, borderColor: "#dce3ec", borderRadius: 12, paddingHorizontal: 14, marginTop: 10, color: "#101828", fontSize: 15 },
  primary: { minHeight: 52, borderRadius: 13, backgroundColor: "#1769e0", alignItems: "center", justifyContent: "center", marginTop: 18 },
  primaryText: { color: "#fff", fontSize: 15, fontWeight: "900" },
  disabled: { opacity: 0.5 },
  error: { color: "#b42318", fontSize: 13, marginTop: 10 },
  result: { marginTop: 16, padding: 13, borderRadius: 13, backgroundColor: "#edf4ff" },
  resultText: { color: "#344054", fontSize: 14, lineHeight: 20 },
  share: { minHeight: 46, backgroundColor: "#1769e0", borderRadius: 11, alignItems: "center", justifyContent: "center", marginTop: 12 },
  shareText: { color: "#fff", fontSize: 14, fontWeight: "800" },
  close: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 8 },
  closeText: { color: "#667085", fontWeight: "800" },
});
