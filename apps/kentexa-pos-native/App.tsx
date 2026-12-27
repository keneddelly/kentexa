import React, { useEffect, useState } from "react";
import { ActivityIndicator, SafeAreaView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { authService } from "./src/auth/authService";
import { createPosScopeKey, type NativeAuthContext } from "./src/auth/roleContext";

export default function App() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("Restoring your Kentexa POS session…");
  const [session, setSession] = useState<NativeAuthContext | null>(null);

  useEffect(() => {
    let active = true;
    authService.restore().then((context) => {
      if (active) { setSession(context); setMessage("Your saved account session is restored."); }
    }).catch(() => {
      if (active) setMessage("Sign in to your Kentexa POS account.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  const signIn = async () => {
    if (!identifier.trim() || !password) { setMessage("Enter your phone/email and password."); return; }
    setBusy(true);
    setMessage("Signing in…");
    try {
      const result = await authService.login(identifier.trim(), password);
      setSession({
        user: result.user,
        activeContext: result.activeContext,
        availableRoles: result.availableRoles,
      });
      setPassword("");
      setMessage("Signed in. Account and role context verified.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to sign in. Try again.");
    } finally { setBusy(false); }
  };

  const signOut = async () => {
    setBusy(true);
    try { await authService.logout(); }
    finally {
      setSession(null);
      setPassword("");
      setBusy(false);
      setMessage("You have signed out.");
    }
  };

  const scopeKey = session ? createPosScopeKey(session.activeContext) : null;

  return <SafeAreaView style={styles.safe}><View style={styles.container}>
    <Text style={styles.brand}>KENTEXA</Text><Text style={styles.heading}>POS</Text>
    <Text style={styles.subtitle}>{message}</Text>
    {session ? <>
      <View style={styles.contextCard}>
        <Text style={styles.contextLabel}>ACTIVE ACCOUNT ROLE</Text>
        <Text style={styles.contextRole}>{session.activeContext.roleType.replace(/_/g, " ")}</Text>
        <Text style={styles.contextDetail}>Account role #{session.activeContext.accountRoleId}</Text>
        <Text style={styles.contextDetail}>User #{session.activeContext.userId}</Text>
        <Text style={styles.contextDetail}>Till data scope verified</Text>
      </View>
      <TouchableOpacity onPress={signOut} disabled={busy} style={styles.secondaryButton}>
        <Text style={styles.secondaryButtonText}>Sign out</Text>
      </TouchableOpacity>
      <Text style={styles.footer}>Native account session · {scopeKey ? "Scoped" : "Not scoped"}</Text>
    </> : <>
      <TextInput value={identifier} onChangeText={setIdentifier} autoCapitalize="none" autoCorrect={false} placeholder="Phone number or email" placeholderTextColor="#8290a3" style={styles.input} editable={!busy} />
      <TextInput value={password} onChangeText={setPassword} secureTextEntry placeholder="Password" placeholderTextColor="#8290a3" style={styles.input} editable={!busy} />
      <TouchableOpacity onPress={signIn} disabled={busy} style={styles.button}>{busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>Sign in</Text>}</TouchableOpacity>
      <Text style={styles.footer}>Secure native app · Credentials stay on this device</Text>
    </>}
  </View></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#f4f7fb" },
  container: { flex: 1, justifyContent: "center", paddingHorizontal: 26 },
  brand: { color: "#1769e0", fontSize: 16, fontWeight: "800", letterSpacing: 3 },
  heading: { color: "#111827", fontSize: 38, fontWeight: "900", marginTop: 6 },
  subtitle: { color: "#526174", fontSize: 15, lineHeight: 22, marginTop: 12, marginBottom: 28 },
  input: { backgroundColor: "#ffffff", borderColor: "#dce3ec", borderWidth: 1, borderRadius: 12, color: "#111827", fontSize: 16, paddingHorizontal: 15, paddingVertical: 15, marginBottom: 13 },
  button: { minHeight: 52, backgroundColor: "#1769e0", borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 5 },
  buttonText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
  contextCard: { backgroundColor: "#ffffff", borderRadius: 16, borderWidth: 1, borderColor: "#dce3ec", padding: 18 },
  contextLabel: { color: "#8290a3", fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  contextRole: { color: "#111827", fontSize: 24, fontWeight: "800", textTransform: "capitalize", marginTop: 8 },
  contextDetail: { color: "#526174", fontSize: 14, marginTop: 6 },
  secondaryButton: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: "#dce3ec", alignItems: "center", justifyContent: "center", marginTop: 14 },
  secondaryButtonText: { color: "#111827", fontSize: 15, fontWeight: "700" },
  footer: { color: "#8290a3", fontSize: 12, textAlign: "center", marginTop: 30 }
});
