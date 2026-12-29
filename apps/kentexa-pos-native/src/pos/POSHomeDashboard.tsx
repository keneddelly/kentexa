import React from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { translate, type PosLanguage } from "../i18n/posTranslations";
import type { PosProduct } from "./catalogue";

type Screen = "home" | "products" | "cart" | "shift" | "reports" | "more";
type Props = {
  language: PosLanguage;
  businessName: string;
  userName: string;
  products: PosProduct[];
  cashierVerified: boolean;
  onNavigate: (screen: Screen) => void;
};

export function POSHomeDashboard({ language, businessName, userName, products, cashierVerified, onNavigate }: Props) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const { width } = useWindowDimensions();
  const tileWidth = width >= 720 ? "23.5%" : "48%";
  const actions: Array<{title:string;detail:string;icon:string;screen:Screen}> = [
    { title: t("salesHistory"), detail: t("viewRecentTransactions"), icon: "▤", screen: "reports" },
    { title: t("products"), detail: t("manageCatalogue"), icon: "▦", screen: "products" },
    { title: t("shift"), detail: t("cashierShift"), icon: "◷", screen: "shift" },
    { title: t("more"), detail: t("businessSettings"), icon: "⚙", screen: "more" },
  ];
  return <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
    <View style={styles.businessCard}>
      <View style={styles.logo}><Text style={styles.logoText}>K</Text></View>
      <View style={styles.businessCopy}>
        <Text style={styles.businessName}>{businessName}</Text>
        <Text style={styles.businessMeta}>Kentexa POS · {t("businessWorkspace")}</Text>
      </View>
      <View style={[styles.statusPill, cashierVerified ? styles.statusGood : styles.statusWait]}>
        <View style={[styles.statusDot, cashierVerified ? styles.dotGood : styles.dotWait]} />
        <Text style={[styles.statusText, cashierVerified ? styles.statusGoodText : styles.statusWaitText]}>{cashierVerified ? t("cashierVerified") : t("cashierNeeded")}</Text>
      </View>
    </View>
    <Text style={styles.greeting}>{t("welcome")}{userName && userName !== t("greetingFallback") ? ", " + userName : ""}</Text>
    <Text style={styles.subheading}>{t("posReady")}</Text>
    <TouchableOpacity accessibilityRole="button" style={styles.primaryAction} onPress={() => onNavigate("products")}>
      <View style={styles.actionIcon}><Text style={styles.actionIconText}>＋</Text></View>
      <View style={styles.actionCopy}>
        <Text style={styles.primaryTitle}>{t("newSale")}</Text>
        <Text style={styles.primaryDetail}>{t("startNewTransaction")}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </TouchableOpacity>
    <Text style={styles.sectionTitle}>{t("quickActions")}</Text>
    <View style={styles.grid}>
      {actions.map((item) => <TouchableOpacity key={item.screen} style={[styles.tile, { width: tileWidth }]} onPress={() => onNavigate(item.screen)}>
        <View style={styles.tileIcon}><Text style={styles.tileIconText}>{item.icon}</Text></View>
        <Text style={styles.tileTitle}>{item.title}</Text>
        <Text style={styles.tileDetail}>{item.detail}</Text>
        <Text style={styles.tileArrow}>›</Text>
      </TouchableOpacity>)}
    </View>
    <View style={styles.summaryCard}>
      <View style={styles.summaryHeader}>
        <Text style={styles.summaryTitle}>{t("tillOverview")}</Text>
        <View style={styles.live}><View style={styles.liveDot}/><Text style={styles.liveText}>{t("live")}</Text></View>
      </View>
      <View style={styles.summaryMetrics}>
        <View style={styles.metric}><Text style={styles.metricValue}>{products.length.toLocaleString()}</Text><Text style={styles.metricLabel}>{t("productsInCatalogue")}</Text></View>
        <View style={styles.metricDivider}/>
        <View style={styles.metric}><Text style={styles.metricValue}>{cashierVerified ? t("verified") : "—"}</Text><Text style={styles.metricLabel}>{t("cashierStatus")}</Text></View>
      </View>
      <Text style={styles.summaryNote}>{t("salesTotalsInReports")}</Text>
      <TouchableOpacity onPress={() => onNavigate("reports")}><Text style={styles.reportLink}>{t("openReports")} ›</Text></TouchableOpacity>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  wrap:{flex:1},content:{padding:18,paddingBottom:28},
  businessCard:{backgroundColor:"#fff",borderRadius:18,padding:14,flexDirection:"row",alignItems:"center",borderWidth:1,borderColor:"#e6ebf2",gap:10},
  logo:{width:44,height:44,borderRadius:14,backgroundColor:"#eaf2ff",alignItems:"center",justifyContent:"center"},
  logoText:{fontSize:24,fontWeight:"900",color:"#1769e0"},
  businessCopy:{flex:1},businessName:{fontSize:16,fontWeight:"800",color:"#101828"},businessMeta:{fontSize:12,color:"#667085",marginTop:3},
  statusPill:{flexDirection:"row",alignItems:"center",gap:5,paddingHorizontal:9,paddingVertical:7,borderRadius:20},
  statusGood:{backgroundColor:"#eaf8ef"},statusWait:{backgroundColor:"#fff5e8"},statusDot:{width:7,height:7,borderRadius:5},dotGood:{backgroundColor:"#159947"},dotWait:{backgroundColor:"#d98216"},
  statusText:{fontSize:10,fontWeight:"800"},statusGoodText:{color:"#16763b"},statusWaitText:{color:"#9b5b08"},
  greeting:{fontSize:25,fontWeight:"900",color:"#111827",marginTop:24},subheading:{fontSize:14,color:"#667085",marginTop:5,marginBottom:18},
  primaryAction:{backgroundColor:"#1769e0",borderRadius:18,padding:18,flexDirection:"row",alignItems:"center",gap:13,minHeight:86},
  actionIcon:{width:44,height:44,borderRadius:14,backgroundColor:"#ffffff26",alignItems:"center",justifyContent:"center"},actionIconText:{fontSize:29,color:"#fff",fontWeight:"400"},
  actionCopy:{flex:1},primaryTitle:{fontSize:19,fontWeight:"900",color:"#fff"},primaryDetail:{fontSize:12,color:"#e7f0ff",marginTop:4},chevron:{fontSize:32,color:"#fff"},
  sectionTitle:{fontSize:17,fontWeight:"900",color:"#111827",marginTop:24,marginBottom:12},
  grid:{flexDirection:"row",flexWrap:"wrap",gap:10},tile:{minHeight:132,backgroundColor:"#fff",borderWidth:1,borderColor:"#e6ebf2",borderRadius:16,padding:13},
  tileIcon:{width:34,height:34,borderRadius:11,backgroundColor:"#edf4ff",alignItems:"center",justifyContent:"center"},tileIconText:{fontSize:19,color:"#1769e0",fontWeight:"800"},
  tileTitle:{fontSize:14,fontWeight:"800",color:"#182230",marginTop:10},tileDetail:{fontSize:11,color:"#667085",marginTop:4},tileArrow:{position:"absolute",right:13,top:17,fontSize:21,color:"#98a2b3"},
  summaryCard:{backgroundColor:"#fff",borderWidth:1,borderColor:"#e6ebf2",borderRadius:18,padding:16,marginTop:20},
  summaryHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},summaryTitle:{fontSize:16,fontWeight:"900",color:"#101828"},
  live:{flexDirection:"row",alignItems:"center",gap:5},liveDot:{width:7,height:7,borderRadius:4,backgroundColor:"#16a34a"},liveText:{fontSize:11,fontWeight:"800",color:"#16803d"},
  summaryMetrics:{flexDirection:"row",alignItems:"center",marginTop:18},metric:{flex:1},metricValue:{fontSize:24,fontWeight:"900",color:"#101828"},metricLabel:{fontSize:11,color:"#667085",marginTop:4},
  metricDivider:{width:1,height:40,backgroundColor:"#e6ebf2",marginHorizontal:14},summaryNote:{fontSize:11,color:"#667085",marginTop:16},reportLink:{fontSize:13,fontWeight:"800",color:"#1769e0",marginTop:12}
});
