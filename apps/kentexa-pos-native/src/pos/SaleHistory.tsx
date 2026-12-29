import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { nativeApi } from "../auth/nativeApi";
import { translate, type PosLanguage } from "../i18n/posTranslations";
import { printPosReceipt, sharePosReceipt } from "./receipt";

type TodaySummary = { ready?: boolean; receipts?: number; total?: number; byMethod?: Record<string, number>; profit?: number | null; expensesTotal?: number; };

type SaleItem = { productName?: string; quantity?: number; unitPrice?: number; lineTotal?: number };
type Sale = {
  id: number; receiptNumber?: string; subtotal?: number; discountAmount?: number; total?: number; amountPaid?: number; balanceDue?: number; changeDue?: number;
  status?: string; createdAt?: string; customerName?: string | null; items?: SaleItem[];
  paymentMethod?: string; isCod?: boolean; creditSale?: boolean; payments?: Array<{method?: string; amount?: number; kind?: string}>;
};
const money = (value: unknown) => Number(value || 0).toLocaleString("en-US");
const dateLabel = (value?: string, fallback = "Date unavailable") => value ? new Date(value).toLocaleString() : fallback;

export function SaleHistory({ language, currentUserId, cashierUserId, cashierPinProof, businessName }: { language: PosLanguage; currentUserId: number; cashierUserId: number | null; cashierPinProof: string | null; businessName: string }) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const paymentMethodLabel = (value?: string) => ({ cash: t("cashMethod"), mpesa: t("mpesaMethod"), airtel_money: t("airtelMoneyMethod"), tigo_pesa: t("tigoPesaMethod"), halopesa: t("halopesaMethod"), bank: t("bankMethod") }[value || ""] || (value || "—").replace(/_/g, " "));
  const saleStatusLabel = (value?: string) => ({ completed: t("statusCompleted"), pending: t("statusPending"), failed: t("statusFailed"), rejected: t("statusFailed"), cancelled: t("statusCancelled"), refunded: t("statusRefunded") }[(value || "").toLowerCase()] || value || "—");
  const [sales, setSales] = useState<Sale[]>([]);
  const [today, setToday] = useState<TodaySummary | null>(null);
  const [todayError, setTodayError] = useState("");
  const [selected, setSelected] = useState<Sale | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(t("loadRecentSales"));
  const [collectMethod, setCollectMethod] = useState("cash");
  const load = useCallback(async () => {
    setBusy(true); setMessage(t("loadingSales"));
    try {
    const [salesResult, todayResult] = await Promise.allSettled([
      nativeApi.get<Sale[]>("/sales?channel=local_pos&limit=50"),
      nativeApi.request<TodaySummary>(
        "/sales/pos/today" + (cashierUserId !== null ? "?cashierUserId=" + cashierUserId : ""),
        { headers: cashierPinProof ? { "x-pos-cashier-proof": cashierPinProof } : {} },
      ),
    ]);
    if (salesResult.status === "fulfilled") {
      const rows = salesResult.value;
      setSales(Array.isArray(rows) ? rows : []);
      setMessage(Array.isArray(rows) && rows.length ? t("latest50Sales") : t("noPosSales"));
    } else {
      setMessage(salesResult.reason instanceof Error ? salesResult.reason.message : t("loadSalesFailed"));
    }
    if (todayResult.status === "fulfilled") {
      setToday(todayResult.value && typeof todayResult.value === "object" ? todayResult.value : null);
      setTodayError("");
    } else {
      setToday(null);
      setTodayError(todayResult.reason instanceof Error ? todayResult.reason.message : t("todaySummaryFailed"));
    }
    } finally { setBusy(false); }
  }, [language, cashierUserId, cashierPinProof]);
  useEffect(() => { void load(); }, [load]);
  const openSale = async (sale: Sale) => {
    setBusy(true);
    try {
      const detail = await nativeApi.get<Sale>("/sales/" + sale.id);
      setSelected(detail);
    } catch (error) { setMessage(error instanceof Error ? error.message : t("receiptLoadFailed")); }
    finally { setBusy(false); }
  };
  const collectBalance = async () => {
    if (!selected || Number(selected.balanceDue || 0) <= 0 || busy) return;
    setBusy(true);
    try {
      if (cashierUserId !== null && cashierUserId !== currentUserId && !/^[a-f0-9]{64}$/i.test(cashierPinProof || "")) { setMessage(t("verifyCashierFirst")); setBusy(false); return; }
      const payload = { paymentMethod: collectMethod, ...(cashierUserId !== null && cashierUserId !== currentUserId ? { cashierUserId, cashierPinProof } : {}) };
      const updated = await nativeApi.post<Sale>("/sales/" + selected.id + "/collect-cod-balance", payload);
      setSelected(updated);
      await load();
      setMessage(t("balanceRecorded"));
    } catch (error) {
      // The server may have committed the collection while the response was lost.
      // Re-read the authoritative sale before telling the cashier to retry.
      try {
        const latest = await nativeApi.get<Sale>("/sales/" + selected.id);
        if (latest.status === "completed" && Number(latest.balanceDue || 0) <= 0) {
          setSelected(latest);
          await load();
          setMessage(t("balanceAlreadyRecorded"));
          return;
        }
      } catch {
        // Keep the original request error; the server state could not be verified.
      }
      setMessage(error instanceof Error ? error.message : t("balanceVerifyFailed"));
    }
    finally { setBusy(false); }
  };
  const recentTotal = sales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  return <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
    <View style={styles.header}><Text style={styles.heading}>{selected ? t("salesHistory") : t("reportsTitle")}</Text><TouchableOpacity disabled={busy} onPress={() => selected ? setSelected(null) : load()}><Text style={styles.action}>{selected ? t("back") : t("retry")}</Text></TouchableOpacity></View>
    <Text style={styles.meta}>{message}</Text>
    {!selected ? <>
      <View style={styles.todayCard}>
        <View style={styles.todayHeader}>
          <Text style={styles.todayTitle}>{t("todayPosSummary")}</Text>
          <Text style={styles.todayDate}>{t("tanzaniaToday")}</Text>
        </View>
        {today ? <>
          <Text style={styles.todayTotal}>TZS {money(today.total)}</Text>
          <Text style={styles.todayMeta}>{Number(today.receipts || 0)} {t("todayReceipts")}</Text>
          <View style={styles.todayDivider}/>
          <Text style={styles.todaySection}>{t("paymentsByMethod")}</Text>
          {(["cash", "mpesa", "airtel_money", "tigo_pesa", "halopesa", "bank", "other", "deni"] as const).map((method) => {
            const amount = Number(today.byMethod?.[method] || 0);
            if (amount <= 0) return null;
            return <View key={method} style={styles.todayMethodRow}>
              <Text style={styles.todayMethod}>{method === "deni" ? t("outstandingDebt") : paymentMethodLabel(method)}</Text>
              <Text style={styles.todayAmount}>TZS {money(amount)}</Text>
            </View>;
          })}
          <View style={styles.todayDivider}/>
          <View style={styles.todayMethodRow}><Text style={styles.todayMethodStrong}>{t("cashInDrawer")}</Text><Text style={styles.todayAmountStrong}>TZS {money(today.byMethod?.cash || 0)}</Text></View>
          <View style={styles.todayMethodRow}><Text style={styles.todayMethodStrong}>{t("nonCashReceived")}</Text><Text style={styles.todayAmountStrong}>TZS {money(["mpesa", "airtel_money", "tigo_pesa", "halopesa", "bank", "other"].reduce((sum, key) => sum + Number(today.byMethod?.[key] || 0), 0))}</Text></View>
          {today.ready === false ? <Text style={styles.todayFootnote}>{t("shiftFeaturesUnavailable")}</Text> : null}
        </> : <Text style={styles.todayError}>{todayError || t("todaySummaryLoading")}</Text>}
      </View>
      <View style={styles.reportCard}>
      <Text style={styles.reportEyebrow}>{t("latestTransactions")}</Text>
      <Text style={styles.reportTotal}>TZS {money(recentTotal)}</Text>
      <View style={styles.reportMetrics}>
        <View style={styles.reportMetric}><Text style={styles.reportMetricValue}>{sales.length}</Text><Text style={styles.reportMetricLabel}>{t("transactionCount")}</Text></View>
        <View style={styles.reportMetricDivider}/>
        <View style={styles.reportMetric}><Text style={styles.reportMetricValue}>{t("upToLast50")}</Text><Text style={styles.reportMetricLabel}>{t("reportCoverage")}</Text></View>
      </View>
      <Text style={styles.reportFootnote}>{t("recentSalesTotal")}</Text>
      </View>
    </> : null}
    {selected ? <>
      <View style={styles.card}>
        <Text style={styles.receipt}>{selected.receiptNumber || t("receiptNumberPrefix") + selected.id}</Text>
        <Text style={styles.meta}>{selected.createdAt ? dateLabel(selected.createdAt, t("dateUnavailable")) : t("dateUnavailable")}</Text>
        <Text style={styles.meta}>{t("customerLabel")} {selected.customerName || t("walkInCustomer")}</Text>
        <Text style={styles.meta}>{t("statusLabel")} {saleStatusLabel(selected.status)} · {t("saleTypeLabel")} {selected.isCod ? t("cod") : selected.creditSale ? t("creditSale") : t("paidSale")}</Text>
        {(selected.items || []).map((item, index) => <View key={index} style={styles.line}><View style={{flex:1}}><Text style={styles.name}>{item.productName || t("item")}</Text><Text style={styles.meta}>{item.quantity || 0} × TZS {money(item.unitPrice)}</Text></View><Text style={styles.name}>TZS {money(item.lineTotal)}</Text></View>)}
        <Text style={styles.meta}>{t("subtotalLabel")}: TZS {money(selected.subtotal)} · {t("discountLabel")}: TZS {money(selected.discountAmount)}</Text>
        <View style={styles.totalLine}><Text style={styles.name}>{t("total")}</Text><Text style={styles.total}>TZS {money(selected.total)}</Text></View>
        <Text style={styles.meta}>{t("paidLabel")}: TZS {money(selected.amountPaid)} · {t("balanceLabel")}: TZS {money(selected.balanceDue)} · {t("changeLabel")}: TZS {money(selected.changeDue)}</Text>
        <Text style={styles.meta}>{t("paymentLabel")} {(selected.payments || []).map(p => (p.kind === "balance_collection" ? t("balanceCollected") + " " : "") + paymentMethodLabel(p.method) + " TZS " + money(p.amount)).join(" · ") || paymentMethodLabel(selected.paymentMethod)}</Text>
        <View style={styles.receiptActions}><TouchableOpacity disabled={busy} style={styles.receiptAction} onPress={() => { void printPosReceipt(selected, businessName, language).catch(error => setMessage(error instanceof Error ? error.message : t("receiptLoadFailed"))); }}><Text style={styles.receiptActionText}>{t("printReceipt")}</Text></TouchableOpacity><TouchableOpacity disabled={busy} style={styles.receiptAction} onPress={() => { void sharePosReceipt(selected, businessName, language).catch(error => setMessage(error instanceof Error ? error.message : t("receiptLoadFailed"))); }}><Text style={styles.receiptActionText}>{t("shareReceipt")}</Text></TouchableOpacity></View>
        {selected.status === "completed" && Number(selected.balanceDue || 0) > 0 && <>
          <Text style={styles.meta}>{t("collectOutstandingBalance")}</Text>
          <View style={styles.methods}>{["cash","mpesa","airtel_money","tigo_pesa","halopesa","bank"].map(method => <TouchableOpacity key={method} disabled={busy} onPress={() => setCollectMethod(method)} style={[styles.method, collectMethod === method && styles.methodActive]}><Text style={[styles.methodText, collectMethod === method && styles.methodTextActive]}>{paymentMethodLabel(method)}</Text></TouchableOpacity>)}</View>
          <TouchableOpacity disabled={busy} onPress={collectBalance} style={styles.collect}><Text style={styles.collectText}>{busy ? t("processing") : t("recordPayment")}</Text></TouchableOpacity>
        </>}
      </View>
    </> : sales.map((sale) => <TouchableOpacity key={sale.id} style={styles.card} disabled={busy} onPress={() => openSale(sale)}>
      <View style={styles.header}><Text style={styles.receipt}>{sale.receiptNumber || t("receiptNumberPrefix") + sale.id}</Text><Text style={styles.name}>TZS {money(sale.total)}</Text></View>
      <Text style={styles.meta}>{sale.createdAt ? dateLabel(sale.createdAt, t("dateUnavailable")) : t("dateUnavailable")} · {saleStatusLabel(sale.status)}</Text>
      <Text style={styles.meta}>{sale.customerName || t("walkInCustomer")} · {sale.items?.length || 0} {t("itemLines")}</Text>
    </TouchableOpacity>)}
  </ScrollView>;
}
const styles = StyleSheet.create({
  wrap:{flex:1},content:{paddingBottom:30},header:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:8},
  heading:{fontSize:22,fontWeight:"900",color:"#111827"},
  todayCard:{backgroundColor:"#fff",borderRadius:16,borderWidth:1,borderColor:"#dce3ec",padding:16,marginTop:12,marginBottom:8},
  todayHeader:{flexDirection:"row",justifyContent:"space-between",alignItems:"center"},
  todayTitle:{fontSize:17,fontWeight:"900",color:"#111827"},todayDate:{fontSize:11,color:"#8290a3"},
  todayTotal:{fontSize:28,fontWeight:"900",color:"#1769e0",marginTop:12},todayMeta:{fontSize:12,color:"#8290a3",marginTop:3},
  todayDivider:{height:1,backgroundColor:"#e8edf3",marginVertical:12},todaySection:{fontSize:13,fontWeight:"800",color:"#111827",marginBottom:5},
  todayMethodRow:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingVertical:5},
  todayMethod:{fontSize:13,color:"#526174"},todayAmount:{fontSize:13,fontWeight:"700",color:"#111827",fontVariant:["tabular-nums"]},
  todayMethodStrong:{fontSize:13,fontWeight:"800",color:"#111827"},todayAmountStrong:{fontSize:13,fontWeight:"900",color:"#1769e0",fontVariant:["tabular-nums"]},
  todayError:{fontSize:13,color:"#b42318",marginTop:8},todayFootnote:{fontSize:11,color:"#8290a3",marginTop:8},
  reportCard:{backgroundColor:"#1769e0",borderRadius:18,padding:18,marginTop:12,marginBottom:8},
  reportEyebrow:{fontSize:12,fontWeight:"700",color:"#e6efff"},
  reportTotal:{fontSize:29,fontWeight:"900",color:"#ffffff",marginTop:8},
  reportMetrics:{flexDirection:"row",alignItems:"center",marginTop:16},
  reportMetric:{flex:1},reportMetricValue:{fontSize:19,fontWeight:"900",color:"#ffffff"},
  reportMetricLabel:{fontSize:11,color:"#e6efff",marginTop:3},
  reportMetricDivider:{width:1,height:34,backgroundColor:"#ffffff55",marginHorizontal:12},
  reportFootnote:{fontSize:10,color:"#e6efff",marginTop:12},
  action:{color:"#1769e0",fontSize:14,fontWeight:"700"},
  meta:{color:"#8290a3",fontSize:12,marginTop:5},card:{backgroundColor:"#fff",borderWidth:1,borderColor:"#dce3ec",borderRadius:12,padding:14,marginTop:10},
  receipt:{color:"#1769e0",fontSize:15,fontWeight:"800"},name:{color:"#111827",fontSize:13,fontWeight:"600"},
  methods:{flexDirection:"row",flexWrap:"wrap",gap:6,marginTop:8},method:{padding:8,borderWidth:1,borderColor:"#dce3ec",borderRadius:8},methodActive:{backgroundColor:"#1769e0",borderColor:"#1769e0"},methodText:{color:"#526174",fontSize:11},methodTextActive:{color:"#fff"},collect:{backgroundColor:"#1769e0",borderRadius:9,minHeight:44,alignItems:"center",justifyContent:"center",marginTop:10},collectText:{color:"#fff",fontWeight:"700"},
  receiptActions:{flexDirection:"row",gap:8,marginTop:14},receiptAction:{flex:1,minHeight:44,borderRadius:9,backgroundColor:"#1769e0",alignItems:"center",justifyContent:"center"},receiptActionText:{color:"#fff",fontSize:13,fontWeight:"800"},
  line:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,paddingVertical:9,borderBottomWidth:1,borderColor:"#eef1f5"},
  totalLine:{flexDirection:"row",justifyContent:"space-between",marginTop:14},total:{fontSize:18,fontWeight:"900",color:"#111827"}
});
