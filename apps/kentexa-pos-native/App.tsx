import React, { useEffect, useState } from "react";
import { ActivityIndicator, SafeAreaView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { authService } from "./src/auth/authService";

export default function App() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Sign in to your Kentexa POS account.");
  const [authenticated, setAuthenticated] = useState(false);\n  useEffect(() => {\n    let active = true;\n    authService.restore().then(() => { if (active) { setAuthenticated(true); setMessage("Your saved account session is restored."); } }).catch(() => undefined);\n    return () => { active = false; };\n  }, []);
  const signIn = async () => {
    if (!identifier.trim() || !password) { setMessage("Enter your phone/email and password."); return; }
    setBusy(true); setMessage("Signing in…");
    try {
      const result = await authService.login(identifier.trim(), password);
      if (result.activeContext) { setAuthenticated(true); setMessage("Signed in. Your account context is ready for the next setup step."); }
      else setMessage("Sign-in requires an additional verification step. Continue with OTP support.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to sign in. Try again."); }
    finally { setBusy(false); }
  };
  return <SafeAreaView style={styles.safe}><View style={styles.container}>
    <Text style={styles.brand}>KENTEXA</Text><Text style={styles.heading}>POS</Text>
    <Text style={styles.subtitle}>{message}</Text>
    {!authenticated && <>
      <TextInput value={identifier} onChangeText={setIdentifier} autoCapitalize="none" autoCorrect={false} placeholder="Phone number or email" placeholderTextColor="#8290a3" style={styles.input} editable={!busy} />
      <TextInput value={password} onChangeText={setPassword} secureTextEntry placeholder="Password" placeholderTextColor="#8290a3" style={styles.input} editable={!busy} />
      <TouchableOpacity onPress={signIn} disabled={busy} style={styles.button}>{busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>Sign in</Text>}</TouchableOpacity>
    </>}
    <Text style={styles.footer}>Secure native app · Credentials stay on this device</Text>
  </View></SafeAreaView>;
}
const styles = StyleSheet.create({
  safe:{flex:1,backgroundColor:"#f4f7fb"},container:{flex:1,justifyContent:"center",paddingHorizontal:26},
  brand:{color:"#1769e0",fontSize:16,fontWeight:"800",letterSpacing:3},heading:{color:"#111827",fontSize:38,fontWeight:"900",marginTop:6},
  subtitle:{color:"#526174",fontSize:15,lineHeight:22,marginTop:12,marginBottom:28},
  input:{backgroundColor:"#ffffff",borderColor:"#dce3ec",borderWidth:1,borderRadius:12,color:"#111827",fontSize:16,paddingHorizontal:15,paddingVertical:15,marginBottom:13},
  button:{minHeight:52,backgroundColor:"#1769e0",borderRadius:12,alignItems:"center",justifyContent:"center",marginTop:5},
  buttonText:{color:"#ffffff",fontSize:16,fontWeight:"700"},footer:{color:"#8290a3",fontSize:12,textAlign:"center",marginTop:34}
});
