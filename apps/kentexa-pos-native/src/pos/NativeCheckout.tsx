import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { nativeApi } from "../auth/nativeApi";
import type { PosProduct } from "./catalogue";
import { addCartLine, buildSalePayload, calculatePayment, type CartLine, type PaymentPart } from "./checkout";

type Props = { products: PosProduct[]; onSaleAccepted: () => void };
const methods: PaymentPart["method"][] = ["cash", "mpesa", "airtel_money", "tigo_pesa", "halopesa", "bank"];
function saleId() { return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const n = Math.floor(Math.random() * 16); return (c === "x" ? n : (n & 3) | 8).toString(16); }); }

export function NativeCheckout({ products, onSaleAccepted }: Props) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [method, setMethod] = useState<PaymentPart["method"]>("cash");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [discount, setDiscount] = useState("0");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const subtotal = cart.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const discountValue = Math.max(0, Number(discount) || 0);
  const total = Math.max(0, subtotal - discountValue);
  const payment = useMemo(() => calculatePayment(total, total ? [{ method, amount: total }] : []), [total, method]);
  const add = (product: PosProduct) => { try { setCart((old) => addCartLine(product, 1, old)); setNotice(""); } catch (e) { setNotice(e instanceof Error ? e.message : "Cannot add item"); } };
  const submit = async () => {
    if (busy || !cart.length) return;
    setBusy(true); setNotice("Sending sale to Kentexa…");
    try {
      const payload = buildSalePayload({ clientSaleId: saleId(), cart, discountAmount: discountValue, payments: [{ method, amount: total }], customerName, customerPhone });
      const result = await nativeApi.post<Record<string, unknown>>("/sales", payload);
      setCart([]); setCustomerName(""); setCustomerPhone(""); setDiscount("0");
      setNotice("Sale accepted. Receipt " + String(result.receiptNumber || result.id || "recorded") + ".");
      onSaleAccepted();
    } catch (e) { setNotice(e instanceof Error ? e.message : "Sale failed. Check connection and try again."); }
    finally { setBusy(false); }
  };
  return <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
    <Text style={styles.heading}>New sale</Text>
    <Text style={styles.sub}>Tap a product to add it to the cart.</Text>
    {products.map((p) => <TouchableOpacity key={p.id} style={styles.product} disabled={busy || p.stock < 1} onPress={() => add(p)}>
      <View style={styles.flex}><Text style={styles.name}>{p.name}</Text><Text style={styles.meta}>Stock {p.stock} · {p.sku || "No SKU"}</Text></View><Text style={styles.price}>TZS {p.price.toLocaleString("en-US")}  +</Text>
    </TouchableOpacity>)}
    <View style={styles.panel}><Text style={styles.heading}>Cart ({cart.length})</Text>
      {cart.map((line) => <View key={line.productId} style={styles.line}><Text style={styles.name}>{line.name} × {line.quantity}</Text><Text style={styles.meta}>TZS {(line.unitPrice * line.quantity).toLocaleString("en-US")}</Text></View>)}
      <TextInput style={styles.input} keyboardType="numeric" value={discount} onChangeText={setDiscount} placeholder="Discount amount (TZS)" />
      <TextInput style={styles.input} value={customerName} onChangeText={setCustomerName} placeholder="Customer name (optional)" />
      <TextInput style={styles.input} value={customerPhone} onChangeText={setCustomerPhone} keyboardType="phone-pad" placeholder="Customer phone (optional)" />
      <Text style={styles.total}>Total TZS {total.toLocaleString("en-US")}</Text>
      <Text style={styles.meta}>Payment method</Text><View style={styles.methods}>{methods.map((m) => <TouchableOpacity key={m} onPress={() => setMethod(m)} style={[styles.chip, method === m && styles.chipActive]}><Text style={[styles.chipText, method === m && styles.chipTextActive]}>{m.replace(/_/g, " ")}</Text></TouchableOpacity>)}</View>
      <Text style={styles.meta}>Amount due TZS {payment.balance.toLocaleString("en-US")}</Text>
      <TouchableOpacity disabled={busy || !cart.length || discountValue > subtotal} onPress={submit} style={[styles.submit, (!cart.length || busy || discountValue > subtotal) && styles.disabled]}><Text style={styles.submitText}>{busy ? "Processing…" : "Complete sale"}</Text></TouchableOpacity>
      {!!notice && <Text style={styles.notice}>{notice}</Text>}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({ wrap: { flex: 1 }, content: { paddingBottom: 30 }, heading: { color: "#111827", fontSize: 20, fontWeight: "800", marginBottom: 6 }, sub: { color: "#8290a3", fontSize: 13, marginBottom: 10 }, product: { minHeight: 58, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderColor: "#e8edf3", paddingVertical: 8, gap: 8 }, flex: { flex: 1 }, name: { color: "#111827", fontSize: 14, fontWeight: "600" }, meta: { color: "#8290a3", fontSize: 12, marginTop: 4 }, price: { color: "#1769e0", fontSize: 13, fontWeight: "800" }, panel: { backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#dce3ec", padding: 14, marginTop: 16 }, line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderBottomWidth: 1, borderColor: "#eef1f5" }, input: { backgroundColor: "#f7f9fc", borderRadius: 9, padding: 12, color: "#111827", marginTop: 10, fontSize: 15 }, total: { color: "#111827", fontSize: 20, fontWeight: "900", marginTop: 14 }, methods: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginVertical: 8 }, chip: { borderWidth: 1, borderColor: "#dce3ec", borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7 }, chipActive: { backgroundColor: "#1769e0", borderColor: "#1769e0" }, chipText: { color: "#526174", fontSize: 12, textTransform: "capitalize" }, chipTextActive: { color: "#fff" }, submit: { backgroundColor: "#1769e0", minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 10, marginTop: 14 }, submitText: { color: "#fff", fontSize: 15, fontWeight: "800" }, disabled: { opacity: 0.45 }, notice: { color: "#526174", fontSize: 13, marginTop: 10 } });