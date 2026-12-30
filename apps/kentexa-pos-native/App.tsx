import React, { useCallback, useEffect, useRef, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { POS_LANGUAGE_OPTIONS, translate, type PosLanguage } from "./src/i18n/posTranslations";
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { authService } from "./src/auth/authService";
import { nativeApi, NativeApiError } from "./src/auth/nativeApi";
import { createPosScopeKey, type NativeAuthContext } from "./src/auth/roleContext";
import { readTillCatalogue, refreshTillCatalogue, type PosProduct } from "./src/pos/catalogue";
import { NativeCheckout } from "./src/pos/NativeCheckout";
import { SaleHistory } from "./src/pos/SaleHistory";
import { POSHomeDashboard } from "./src/pos/POSHomeDashboard";
import { POSFirstUseGuide } from "./src/pos/POSFirstUseGuide";
import { POSFirstRunTour } from "./src/pos/POSFirstRunTour";

export default function App() {
  const [language, setLanguage] = useState<PosLanguage>("en");
  const languageWasSelected = useRef(false);
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync("kentexa-pos-language")
      .then((saved) => {
        if (active && !languageWasSelected.current && (saved === "en" || saved === "sw" || saved === "fr")) {
          setLanguage(saved);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState(t("restoringSession"));
  const [session, setSession] = useState<NativeAuthContext | null>(null);
  const [products, setProducts] = useState<PosProduct[]>([]);
  const [posAccess, setPosAccess] = useState<"checking" | "ready" | "denied" | "offline">("checking");
  const [catalogueMessage, setCatalogueMessage] = useState(t("loadingCatalogue"));
  const [activeScreen, setActiveScreen] = useState<"home" | "products" | "cart" | "shift" | "reports" | "more">("home");
  const [dutyCashier, setDutyCashier] = useState<{userId:number|null; proof:string|null}>({userId:null,proof:null});
  const [roleSwitchLocked, setRoleSwitchLocked] = useState(false);
  const [firstRunTourChecked, setFirstRunTourChecked] = useState(false);
  const [firstRunTourVisible, setFirstRunTourVisible] = useState(false);
  const reportCashierDuty = useCallback((userId: number | null, proof: string | null) => setDutyCashier({ userId, proof }), []);

  useEffect(() => {
    let active = true;
    authService.restore().then((context) => {
      if (active) { setSession(context); setMessage(t("sessionRestored")); }
    }).catch(() => {
      if (active) setMessage(t("signInPrompt"));
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  const changeLanguage = async (next: PosLanguage) => {
    languageWasSelected.current = true;
    setLanguage(next);
    await SecureStore.setItemAsync("kentexa-pos-language", next).catch(() => {});
  };

  const signIn = async () => {
    if (!identifier.trim() || !password) { setMessage(t("enterCredentials")); return; }
    setBusy(true);
    setMessage(t("signingIn"));
    try {
      const result = await authService.login(identifier.trim(), password);
      setSession({
        user: result.user,
        activeContext: result.activeContext,
        availableRoles: result.availableRoles,
      });
      setPassword("");
      setPosAccess("checking");
      setMessage(t("signedInChecking"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("unableSignIn"));
    } finally { setBusy(false); }
  };

  const signOut = async () => {
    setBusy(true);
    try { await authService.logout(); }
    finally {
      setSession(null);
      setDutyCashier({userId:null,proof:null});
      setRoleSwitchLocked(false);
      setPassword("");
      setBusy(false);
      setMessage(t("signedOut"));
    }
  };

  const scopeKey = session ? createPosScopeKey(session.activeContext) : null;

  const checkPosAccess = useCallback(async () => {
    if (!session) return;
    setPosAccess("checking");
    const original = session;
    const candidates = [
      ...original.availableRoles.filter((role) => role.accountRoleId === original.activeContext.accountRoleId),
      ...original.availableRoles.filter((role) => role.accountRoleId !== original.activeContext.accountRoleId && role.status === "active" && role.switchable),
    ];
    let lastContext = original;
    let sawNetworkFailure = false;
    for (const role of candidates) {
      try {
        const candidate = role.accountRoleId === original.activeContext.accountRoleId
          ? original
          : await authService.switchRole(role.accountRoleId);
        lastContext = { user: candidate.user, activeContext: candidate.activeContext, availableRoles: candidate.availableRoles };
        await nativeApi.get("/sales/pos/cashiers");
        setDutyCashier({userId:null,proof:null});
        setRoleSwitchLocked(false);
        setActiveScreen("home");
        setSession(lastContext);
        setPosAccess("ready");
        setMessage(t("posReady"));
        return;
      } catch (error) {
        if (error instanceof NativeApiError && error.status === 403) continue;
        sawNetworkFailure = true;
        break;
      }
    }
    if (sawNetworkFailure) {
      setSession(lastContext);
      setPosAccess("offline");
      return;
    }
    // No available role can operate a till. Restore the original signed-in context
    // so the next sign-in/retry starts from the account's original context.
    if (lastContext.activeContext.accountRoleId !== original.activeContext.accountRoleId) {
      try { await authService.switchRole(original.activeContext.accountRoleId); }
      catch { setSession(lastContext); setPosAccess("offline"); return; }
    }
    setSession(original);
    setPosAccess("denied");
    setMessage(t("noPosBusiness"));
  }, [session]);

  // Run account-wide POS discovery once per signed-in account/role inventory.
  // Updating the active context after a successful discovery must not restart
  // the scan and bounce through roles again.
  const discoveryKey = session
    ? String(session.activeContext.userId) + ":" + session.availableRoles.map((role) => role.accountRoleId).sort((a, b) => a - b).join(",")
    : null;
  useEffect(() => {
    if (!session || !scopeKey) { setProducts([]); setPosAccess("checking"); return; }
    let active = true;
    checkPosAccess().catch(() => { if (active) setPosAccess("offline"); });
    return () => { active = false; };
  // checkPosAccess intentionally captures the session snapshot for this
  // account scan; discoveryKey changes only when the account or role inventory changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discoveryKey]);

  useEffect(() => {
    if (!session || !scopeKey || posAccess !== "ready") { setProducts([]); return; }
    let active = true;
    setCatalogueMessage(t("loadingCatalogue"));
    (async () => {
      try {
        const fresh = await refreshTillCatalogue(scopeKey, session.activeContext.commerceProfileId);
        if (active) { setProducts(fresh); setCatalogueMessage(t("catalogueSynced")); }
      } catch {
        const cached = await readTillCatalogue(scopeKey).catch(() => []);
        if (active) { setProducts(cached); setCatalogueMessage(cached.length ? t("offlineCatalogue") : t("noCachedProducts")); }
      }
    })();
    return () => { active = false; };
  }, [session?.activeContext.accountRoleId, session?.activeContext.contextVersion, scopeKey, posAccess]);
  useEffect(() => {
    if (posAccess !== "ready" || firstRunTourChecked) return;
    let active = true;
    SecureStore.getItemAsync("kentexa-pos-first-run-complete")
      .then((value) => {
        if (!active) return;
        setFirstRunTourVisible(value !== "yes");
        setFirstRunTourChecked(true);
      })
      .catch(() => {
        if (active) {
          setFirstRunTourVisible(true);
          setFirstRunTourChecked(true);
        }
      });
    return () => { active = false; };
  }, [posAccess, firstRunTourChecked]);

  const finishFirstRunTour = async () => {
    setFirstRunTourVisible(false);
    setFirstRunTourChecked(true);
    await SecureStore.setItemAsync("kentexa-pos-first-run-complete", "yes").catch(() => {});
  };

  const userRecord = session?.user || {};
  const userName = (typeof userRecord.name === "string" && userRecord.name.trim()) ? userRecord.name.trim() : (typeof userRecord.fullName === "string" && userRecord.fullName.trim()) ? userRecord.fullName.trim() : (typeof userRecord.firstName === "string" && userRecord.firstName.trim()) ? userRecord.firstName.trim() : "";
  const businessName = session?.activeContext.displayName || t("businessWorkspace");
  const navigate = (screen: "home" | "products" | "cart" | "shift" | "reports" | "more") => setActiveScreen(screen);
  const nativeView = activeScreen === "products" || activeScreen === "cart" || activeScreen === "shift" || activeScreen === "more";
  const nativeScreen = activeScreen === "cart" || activeScreen === "shift" || activeScreen === "more" ? activeScreen : "products";

  return <SafeAreaProvider><SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
    <View style={styles.appContainer}>
      {!session ? <View style={styles.container}>
        <View style={styles.topBar}>
          <Text style={styles.languageLabel}>{t("language")}</Text>
          <View style={styles.languagePicker}>
            {POS_LANGUAGE_OPTIONS.map((option) => <TouchableOpacity key={option.value} onPress={() => changeLanguage(option.value)} style={[styles.languageOption, language === option.value && styles.languageOptionActive]}>
              <Text style={[styles.languageOptionText, language === option.value && styles.languageOptionTextActive]}>{option.label}</Text>
            </TouchableOpacity>)}
          </View>
        </View>
        <Text style={styles.brand}>KENTEXA</Text><Text style={styles.heading}>POS</Text>
        <Text style={styles.subtitle}>{message}</Text>
        <TextInput value={identifier} onChangeText={setIdentifier} autoCapitalize="none" autoCorrect={false} placeholder={t("phoneOrEmail")} placeholderTextColor="#8290a3" style={styles.input} editable={!busy} />
        <TextInput value={password} onChangeText={setPassword} secureTextEntry placeholder={t("password")} placeholderTextColor="#8290a3" style={styles.input} editable={!busy} />
        <TouchableOpacity onPress={signIn} disabled={busy} style={styles.button}>{busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>{t("signIn")}</Text>}</TouchableOpacity>
        <View style={styles.createAccountBlock}>
          <Text style={styles.createAccountHint}>{t("newToKentexa")}</Text>
          <TouchableOpacity accessibilityRole="link" onPress={() => Linking.openURL("https://kentexa.com").catch(() => setMessage(t("unableOpenKentexa")))} disabled={busy} style={styles.createAccountButton}>
            <Text style={styles.createAccountText}>{t("createAccount")}</Text>
          </TouchableOpacity>
          <Text style={styles.createAccountNote}>{t("createAccountNote")}</Text>
        </View>
        <Text style={styles.footer}>{t("secureSession")}</Text>
      </View> : <>
        <View style={styles.appHeader}>
          <View><Text style={styles.appBrand}>KENTEXA <Text style={styles.appBrandAccent}>POS</Text></Text>
            <Text style={styles.appMeta}>{businessName} · {session.activeContext.roleType.replace(/_/g," ")}</Text></View>
          <View style={styles.headerLanguages}>
            {POS_LANGUAGE_OPTIONS.map((option) => <TouchableOpacity key={option.value} onPress={() => changeLanguage(option.value)} style={[styles.headerLanguage, language === option.value && styles.headerLanguageActive]}>
              <Text style={[styles.headerLanguageText, language === option.value && styles.headerLanguageTextActive]}>{option.value.toUpperCase()}</Text>
            </TouchableOpacity>)}
          </View>
        </View>
        {posAccess === "checking" ? <View style={styles.accessCard}><ActivityIndicator color="#1769e0" /><Text style={styles.accessTitle}>{t("checkingAccess")}</Text><Text style={styles.accessBody}>{t("checkingAccessBody")}</Text></View> : null}
        {posAccess === "denied" ? <View style={styles.accessCard}><Text style={styles.accessTitle}>{t("noPosAccess")}</Text><Text style={styles.accessBody}>{t("noPosAccessBody")}</Text><TouchableOpacity onPress={() => Linking.openURL("https://kentexa.com")} style={styles.accessAction}><Text style={styles.accessActionText}>{t("openKentexa")}</Text></TouchableOpacity></View> : null}
        {posAccess === "offline" ? <View style={styles.accessCard}><Text style={styles.accessTitle}>{t("cannotVerify")}</Text><Text style={styles.accessBody}>{t("offlineBody")}</Text><TouchableOpacity onPress={checkPosAccess} style={styles.accessAction}><Text style={styles.accessActionText}>{t("retry")}</Text></TouchableOpacity></View> : null}
        {posAccess === "ready" ? <View style={styles.screenBody}>
          {activeScreen === "home" ? <POSHomeDashboard language={language} businessName={businessName} userName={userName} products={products} cashierVerified={Boolean(dutyCashier.proof)} onNavigate={navigate} /> : null}
          <View style={[styles.nativeFlow, activeScreen === "more" && styles.moreFlow, !nativeView && styles.hiddenFlow]}>
            <NativeCheckout key={scopeKey || "no-scope"} businessName={businessName} language={language} screen={nativeScreen} products={products} scopeKey={scopeKey || ""} currentUserId={session.activeContext.userId} onCashierDutyChange={reportCashierDuty} onRoleSwitchLockChange={setRoleSwitchLocked} onNavigateToCart={() => navigate("cart")} onSaleAccepted={async () => {
              if (scopeKey) {
                const refreshed = await refreshTillCatalogue(scopeKey, session.activeContext.commerceProfileId);
                setProducts(refreshed);
              }
            }} />
          </View>
          {activeScreen === "reports" ? <SaleHistory key={scopeKey || "no-scope"} businessName={businessName} language={language} currentUserId={session.activeContext.userId} cashierUserId={dutyCashier.userId} cashierPinProof={dutyCashier.proof} /> : null}
          {activeScreen === "more" ? <ScrollView style={styles.moreSettings} contentContainerStyle={styles.moreSettingsContent}>
            <Text style={styles.sectionHeading}>{t("more")}</Text>
            <Text style={styles.sectionDescription}>{t("businessTools")}</Text>
            <POSFirstUseGuide language={language} />
            <View style={styles.moreActions}>
              {([
                ["products","▦",t("products"),t("manageCatalogue")],
                ["reports","▤",t("salesHistory"),t("viewRecentTransactions")],
                ["shift","◷",t("shift"),t("cashierShift")],
              ] as const).map(([screen,icon,label,detail]) => <TouchableOpacity key={screen} style={styles.moreAction} onPress={() => navigate(screen)}>
                <Text style={styles.moreActionIcon}>{icon}</Text>
                <View style={styles.moreActionCopy}><Text style={styles.moreActionTitle}>{label}</Text><Text style={styles.moreActionDetail}>{detail}</Text></View>
                <Text style={styles.moreActionArrow}>›</Text>
              </TouchableOpacity>)}
            </View>
            <Text style={styles.sectionDescription}>{t("language")}</Text>
            <View style={styles.languagePicker}>
              {POS_LANGUAGE_OPTIONS.map((option) => <TouchableOpacity key={option.value} onPress={() => changeLanguage(option.value)} style={[styles.languageOption, language === option.value && styles.languageOptionActive]}>
                <Text style={[styles.languageOptionText, language === option.value && styles.languageOptionTextActive]}>{option.label}</Text>
              </TouchableOpacity>)}
            </View>
            <TouchableOpacity onPress={signOut} disabled={busy} style={styles.signOutButton}><Text style={styles.signOutText}>{t("signOut")}</Text></TouchableOpacity>
          </ScrollView> : null}
        </View> : null}
        {posAccess === "ready" ? <View style={styles.bottomNav}>
          {([["home","⌂",t("home")],["cart","▣",t("sales")],["products","▦",t("products")],["reports","▤",t("reportsTitle")],["more","•••",t("more")]] as const).map(([screen,icon,label]) => <TouchableOpacity key={screen} onPress={() => navigate(screen)} style={styles.navItem}>
            <Text style={[styles.navIcon, activeScreen === screen && styles.navActive]}>{icon}</Text><Text style={[styles.navLabel, activeScreen === screen && styles.navActive]}>{label}</Text>
          </TouchableOpacity>)}
        </View> : null}
      </>}
    </View>
  </SafeAreaView></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#f4f7fb" },
  appContainer: { flex: 1, backgroundColor: "#f4f7fb" },
  container: { flex: 1, justifyContent: "center", paddingHorizontal: 26 },
  appHeader: { minHeight: 66, paddingHorizontal: 18, paddingVertical: 12, backgroundColor: "#ffffff", borderBottomWidth: 1, borderBottomColor: "#e6ebf2", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  appBrand: { fontSize: 18, fontWeight: "900", color: "#111827", letterSpacing: 1 },
  appBrandAccent: { color: "#1769e0" },
  appMeta: { fontSize: 11, color: "#667085", marginTop: 3, textTransform: "capitalize" },
  headerLanguages: { flexDirection: "row", alignItems: "center", gap: 5 },
  headerLanguage: { paddingHorizontal: 8, paddingVertical: 7, borderRadius: 9, backgroundColor: "#f2f4f7" },
  headerLanguageActive: { backgroundColor: "#1769e0" },
  headerLanguageText: { fontSize: 10, fontWeight: "900", color: "#667085" },
  headerLanguageTextActive: { color: "#ffffff" },
  screenBody: { flex: 1 },
  nativeFlow: { flex: 1 },
  hiddenFlow: { display: "none" },
  moreFlow: { flex: 0, maxHeight: 320 },
  bottomNav: { minHeight: 66, backgroundColor: "#ffffff", borderTopWidth: 1, borderTopColor: "#e6ebf2", flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingBottom: 3 },
  navItem: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2 },
  navIcon: { fontSize: 21, color: "#98a2b3", fontWeight: "700" },
  navLabel: { fontSize: 10, color: "#667085", fontWeight: "700" },
  navActive: { color: "#1769e0" },
  moreSettings: { flex: 1 },
  moreSettingsContent: { padding: 20, paddingBottom: 28 },
  sectionHeading: { fontSize: 23, fontWeight: "900", color: "#101828" },
  sectionDescription: { fontSize: 13, color: "#667085", marginTop: 18, marginBottom: 10 },
  moreActions: { gap: 9 },
  moreAction: { minHeight: 58, backgroundColor: "#ffffff", borderRadius: 13, borderWidth: 1, borderColor: "#e6ebf2", flexDirection: "row", alignItems: "center", paddingHorizontal: 13, gap: 11 },
  moreActionIcon: { fontSize: 20, color: "#1769e0", width: 26, textAlign: "center" },
  moreActionCopy: { flex: 1 },
  moreActionTitle: { fontSize: 14, fontWeight: "800", color: "#182230" },
  moreActionDetail: { fontSize: 11, color: "#667085", marginTop: 2 },
  moreActionArrow: { fontSize: 22, color: "#98a2b3" },
  signOutButton: { minHeight: 48, borderRadius: 13, borderWidth: 1, borderColor: "#f0b7b7", alignItems: "center", justifyContent: "center", marginTop: 26, backgroundColor: "#fff" },
  signOutText: { fontSize: 15, fontWeight: "800", color: "#b42318" },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  languageLabel: { color: "#526174", fontSize: 13, fontWeight: "700" },
  languagePicker: { flexDirection: "row", gap: 5, flexWrap: "wrap", justifyContent: "flex-end" },
  languageOption: { paddingHorizontal: 9, paddingVertical: 7, borderRadius: 9, borderWidth: 1, borderColor: "#dce3ec", backgroundColor: "#ffffff" },
  languageOptionActive: { backgroundColor: "#1769e0", borderColor: "#1769e0" },
  languageOptionText: { color: "#526174", fontSize: 11, fontWeight: "700" },
  languageOptionTextActive: { color: "#ffffff" },
  brand: { color: "#1769e0", fontSize: 16, fontWeight: "800", letterSpacing: 3 },
  heading: { color: "#111827", fontSize: 38, fontWeight: "900", marginTop: 6 },
  subtitle: { color: "#526174", fontSize: 15, lineHeight: 22, marginTop: 12, marginBottom: 28 },
  input: { backgroundColor: "#ffffff", borderColor: "#dce3ec", borderWidth: 1, borderRadius: 12, color: "#111827", fontSize: 16, paddingHorizontal: 15, paddingVertical: 15, marginBottom: 13 },
  button: { minHeight: 52, backgroundColor: "#1769e0", borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 5 },
  buttonText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
  createAccountBlock: { alignItems: "center", marginTop: 20 },
  createAccountHint: { color: "#526174", fontSize: 14 },
  createAccountButton: { paddingVertical: 10, paddingHorizontal: 12 },
  createAccountText: { color: "#1769e0", fontSize: 15, fontWeight: "800" },
  createAccountNote: { color: "#8290a3", fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 2 },
  posHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14, gap: 10 },
  posHeaderCopy: { flex: 1 },
  posHeaderTitle: { color: "#111827", fontSize: 21, fontWeight: "800" },
  posHeaderMeta: { color: "#8290a3", fontSize: 12, marginTop: 3, textTransform: "capitalize" },
  accessCard: { backgroundColor: "#ffffff", borderRadius: 14, borderWidth: 1, borderColor: "#dce3ec", padding: 18, marginTop: 10 },
  accessTitle: { color: "#111827", fontSize: 17, fontWeight: "800", marginTop: 8 },
  accessBody: { color: "#526174", fontSize: 14, lineHeight: 21, marginTop: 8 },
  accessAction: { alignSelf: "flex-start", minHeight: 42, justifyContent: "center", paddingHorizontal: 14, borderRadius: 9, backgroundColor: "#1769e0", marginTop: 14 },
  accessActionText: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  contextRole: { color: "#111827", fontSize: 24, fontWeight: "800", textTransform: "capitalize", marginTop: 8 },
  contextDetail: { color: "#526174", fontSize: 14, marginTop: 6 },
  catalogueCard: { backgroundColor: "#ffffff", borderRadius: 16, borderWidth: 1, borderColor: "#dce3ec", padding: 16, marginTop: 14 },
  catalogueHeading: { color: "#111827", fontSize: 13, fontWeight: "800", letterSpacing: 1 },
  catalogueStatus: { color: "#8290a3", fontSize: 12, marginTop: 6, marginBottom: 8 },
  emptyText: { color: "#526174", fontSize: 13, lineHeight: 19, marginVertical: 8 },
  productRow: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#eef1f5", gap: 8 },
  productInfo: { flex: 1 },
  productName: { color: "#111827", fontSize: 14, fontWeight: "600" },
  productMeta: { color: "#8290a3", fontSize: 11, marginTop: 3 },
  productPrice: { color: "#1769e0", fontSize: 13, fontWeight: "800" },
  roleHeading: { color: "#8290a3", fontSize: 11, fontWeight: "800", letterSpacing: 1, marginTop: 20, marginBottom: 8 },
  roleOption: { minHeight: 42, borderTopWidth: 1, borderTopColor: "#eef1f5", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  roleOptionActive: { opacity: 0.65 },
  roleOptionText: { color: "#111827", fontSize: 14, textTransform: "capitalize" },
  roleOptionMeta: { color: "#1769e0", fontSize: 12, fontWeight: "700" },
  screenTabs: { flexDirection: "row", gap: 8, marginTop: 12, marginBottom: 10 },
  screenTab: { flex: 1, minHeight: 42, borderRadius: 9, borderWidth: 1, borderColor: "#dce3ec", alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff" },
  screenTabActive: { backgroundColor: "#1769e0", borderColor: "#1769e0" },
  screenTabText: { color: "#526174", fontSize: 13, fontWeight: "700" },
  screenTabTextActive: { color: "#ffffff" },
  secondaryButton: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: "#dce3ec", alignItems: "center", justifyContent: "center", marginTop: 14 },
  secondaryButtonText: { color: "#111827", fontSize: 15, fontWeight: "700" },
  footer: { color: "#8290a3", fontSize: 12, textAlign: "center", marginTop: 30 }
});
