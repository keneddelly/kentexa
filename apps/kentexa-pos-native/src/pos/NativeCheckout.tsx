import React, { useEffect, useMemo, useRef, useState } from "react";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { translate, type PosLanguage } from "../i18n/posTranslations";
import * as Crypto from "expo-crypto";
import { AppState, Image, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { nativeApi } from "../auth/nativeApi";
import { secureCredentials } from "../auth/secureCredentials";
import type { PosProduct } from "./catalogue";
import { acknowledgeSale, enqueueSale, getScopedMetadata, listQueuedSales, markSaleFailed, setScopedMetadata, type QueuedSale } from "../storage/posDatabase";
import { addCartLine, buildSalePayload, calculatePayment, type CartLine, type PaymentPart } from "./checkout";
import { printPosReceipt, sharePosReceipt, type PosReceipt } from "./receipt";

type Props = { businessName: string; language: PosLanguage; screen: "products" | "cart" | "shift" | "more"; products: PosProduct[]; scopeKey: string; currentUserId: number; onSaleAccepted: () => void | Promise<void>; onCashierDutyChange?: (userId: number | null, proof: string | null) => void; onRoleSwitchLockChange?: (locked: boolean) => void; onNavigateToCart?: () => void };
type StockLocation = { id: number; label: string };
type Cashier = { userId: number; name: string; owner: boolean; hasPin: boolean; salt?: string | null; pinHash?: string | null };
const methods: PaymentPart["method"][] = ["cash", "mpesa", "airtel_money", "tigo_pesa", "halopesa", "bank"];
function saleId() { return Crypto.randomUUID(); }

export function NativeCheckout({ businessName, language, screen, products, scopeKey, currentUserId, onSaleAccepted, onCashierDutyChange, onRoleSwitchLockChange, onNavigateToCart }: Props) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const { width: viewportWidth } = useWindowDimensions();
  const isTablet = viewportWidth >= 800;
  const productColumns = viewportWidth >= 1400 ? 4 : viewportWidth >= 1050 ? 3 : 2;
  const productCardWidth = productColumns === 4 ? "23.5%" : productColumns === 3 ? "31.5%" : "48%";
  const methodLabel = (value: string) => ({ cash: t("cashMethod"), mpesa: t("mpesaMethod"), airtel_money: t("airtelMoneyMethod"), tigo_pesa: t("tigoPesaMethod"), halopesa: t("halopesaMethod"), bank: t("bankMethod") }[value] || value.replace(/_/g, " "));
  const [cart, setCart] = useState<CartLine[]>([]);
  const [productQuery, setProductQuery] = useState("");
  const [addProductOpen, setAddProductOpen] = useState(false);
  const [newProduct, setNewProduct] = useState<{ name: string; description: string; price: string; cost: string; stock: string; sku: string; barcode: string; imageUrls: string[]; category: string; subcategory: string; weightKg: string }>({ name: "", description: "", price: "", cost: "", stock: "0", sku: "", barcode: "", imageUrls: [], category: "", subcategory: "", weightKg: "" });
  const [publishOnline, setPublishOnline] = useState(false);
  const [categorySuggestion, setCategorySuggestion] = useState("");
  const [categorySuggestionBusy, setCategorySuggestionBusy] = useState(false);
  const [productSaveBusy, setProductSaveBusy] = useState(false);
  const [photoUploadBusy, setPhotoUploadBusy] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [scannerVisible, setScannerVisible] = useState(false);
  const [productPhotoCameraOpen, setProductPhotoCameraOpen] = useState(false);
  const productCameraRef = useRef<CameraView>(null);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const scanLock = useRef(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  useEffect(() => {
    if (screen !== "products") {
      setScannerVisible(false);
      setTorchEnabled(false);
      scanLock.current = false;
    }
  }, [screen]);
  const [method, setMethod] = useState<PaymentPart["method"]>("cash");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentParts, setPaymentParts] = useState<PaymentPart[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [discount, setDiscount] = useState("0");
  const [saleType, setSaleType] = useState<"paid" | "credit" | "cod">("paid");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [acceptedReceipt, setAcceptedReceipt] = useState<PosReceipt | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [pendingSale, setPendingSale] = useState<{ clientSaleId: string; body: Record<string, unknown> } | null>(null);
  const [failedQueueCount, setFailedQueueCount] = useState(0);
  const [failedQueuedSales, setFailedQueuedSales] = useState<QueuedSale[]>([]);
  const [stockLocations, setStockLocations] = useState<StockLocation[]>([]);
  const [managedProductIds, setManagedProductIds] = useState<number[]>([]);
  const [stockLocationId, setStockLocationId] = useState<number | null>(null);
  const [locationStatus, setLocationStatus] = useState(t("loadingStockLocations"));
  const [cashiers, setCashiers] = useState<Cashier[]>([]);
  const [selectedCashier, setSelectedCashier] = useState<Cashier | null>(null);
  const [cashierPin, setCashierPin] = useState("");
  const [cashierUserId, setCashierUserId] = useState<number | null>(null);
  const [cashierPinProof, setCashierPinProof] = useState<string | null>(null);
  const [cashierStatus, setCashierStatus] = useState(t("loadingCashiers"));
  const [foregroundRefresh, setForegroundRefresh] = useState(0);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setForegroundRefresh((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => { onCashierDutyChange?.(cashierUserId, cashierPinProof); }, [cashierUserId, cashierPinProof, onCashierDutyChange]);
  const [shift, setShift] = useState<{id: number; openingFloat: number; expected: number} | null>(null);
  const [shiftFloat, setShiftFloat] = useState("0");
  const [countedCash, setCountedCash] = useState("");
  const [shiftBusy, setShiftBusy] = useState(false);
  const [shiftStatus, setShiftStatus] = useState(t("checkingShift"));
  const [shiftStatusCode, setShiftStatusCode] = useState<"checking" | "open" | "none" | "error">("checking");
  const [debts, setDebts] = useState<Array<{key:string;name:string;phone?:string|null;owed:number;sales:Array<{id:number;receiptNumber?:string;balanceDue:number}>}>>([]);
  const [suppliers, setSuppliers] = useState<Array<{id:number;name:string;phone?:string|null;owed:number}>>([]);
  const [supplierId, setSupplierId] = useState<number|null>(null);
  const [supplierAmount, setSupplierAmount] = useState("");
  const [supplierMethod, setSupplierMethod] = useState<PaymentPart["method"]>("cash");
  const [pendingSupplierPayment, setPendingSupplierPayment] = useState<{operationKey:string;supplierId:number;amount:number;method:PaymentPart["method"]}|null>(null);
  const [supplierStatus, setSupplierStatus] = useState(t("supplierDebtsNotLoaded"));
  const [debtAmount, setDebtAmount] = useState("");
  const [debtMethod, setDebtMethod] = useState<PaymentPart["method"]>("cash");
  const [debtCustomerKey, setDebtCustomerKey] = useState<string|null>(null);
  const [pendingDebtPayment, setPendingDebtPayment] = useState<{operationKey:string;customerKey:string;amount:number;method:PaymentPart["method"]}|null>(null);
  const [debtStatus, setDebtStatus] = useState(t("customerDebtsNotLoaded"));
  const [debtBusy, setDebtBusy] = useState(false);
  const productCategories = useMemo(() => ["All", ...Array.from(new Set(products.map((p) => p.category).filter((x): x is string => Boolean(x))))], [products]);
  const normalizedQuery = productQuery.trim().toLowerCase();
  const visibleProducts = products.filter((p) =>
    (selectedCategory === "All" || p.category === selectedCategory) &&
    [p.name, p.sku || "", p.barcode || "", p.category || ""].some((v) => v.toLowerCase().includes(normalizedQuery)));
  const subtotal = cart.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const discountValue = Number(discount);
  const validDiscount = Number.isFinite(discountValue) && discountValue >= 0 && discountValue <= subtotal;
  const total = Math.max(0, subtotal - (validDiscount ? discountValue : 0));
  const payment = useMemo(() => calculatePayment(total, paymentParts), [total, paymentParts]);
  const captureProductPhoto = async () => {
    if (!cameraPermission?.granted) { const result = await requestCameraPermission(); if (!result.granted) { setNotice(t("cameraPermissionDenied")); return; } }
    setProductPhotoCameraOpen(true);
  };
  const chooseProductPhoto = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        allowsMultipleSelection: true,
        selectionLimit: 5,
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.length) return;
      const remaining = Math.max(0, 5 - newProduct.imageUrls.length);
      const assets = result.assets.slice(0, remaining);
      if (!assets.length) { setNotice(t("productImageLimit")); return; }
      setPhotoUploadBusy(true);
      const uploaded = await nativeApi.uploadImages(assets.map((asset, index) => ({
        uri: asset.uri,
        name: asset.fileName || `kentexa-product-${Date.now()}-${index + 1}.jpg`,
        type: asset.mimeType || "image/jpeg",
      })));
      if (uploaded.urls.length !== assets.length || uploaded.urls.some((url) => !url.startsWith("https://"))) throw new Error(t("productPhotoUploadFailed"));
      setNewProduct((old) => ({ ...old, imageUrls: [...old.imageUrls, ...uploaded.urls].slice(0, 5) }));
      setNotice(t("productPhotoReady"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t("productPhotoUploadFailed"));
    } finally {
      setPhotoUploadBusy(false);
    }
  };
  const takeAndUploadProductPhoto = async () => {
    try {
      if (newProduct.imageUrls.length >= 5) { setNotice(t("productImageLimit")); return; }
      const photo = await productCameraRef.current?.takePictureAsync({ quality: 0.82 });
      if (!photo?.uri) return;
      setPhotoUploadBusy(true);
      const uploaded = await nativeApi.uploadImages([{ uri: photo.uri, name: `kentexa-product-${Date.now()}.jpg`, type: "image/jpeg" }]);
      const url = uploaded.urls?.[0];
      if (!url || !url.startsWith("https://")) throw new Error(t("productPhotoUploadFailed"));
      setNewProduct((old) => ({ ...old, imageUrls: [...old.imageUrls, url].slice(0, 5) }));
      setProductPhotoCameraOpen(false);
      setNotice(t("productPhotoReady"));
    } catch (error) { setNotice(error instanceof Error ? error.message : t("productPhotoUploadFailed")); }
    finally { setPhotoUploadBusy(false); }
  };
  const categorySuggestionRequest = useRef(0);
  const suggestProductCategory = async (force = false) => {
    const title = newProduct.name.trim();
    const details = newProduct.description.trim();
    if (!force && !publishOnline) return;
    if (title.length < 3) {
      setCategorySuggestion("");
      setCategorySuggestionBusy(false);
      return;
    }
    const requestId = ++categorySuggestionRequest.current;
    setCategorySuggestionBusy(true);
    setCategorySuggestion("");
    try {
      const suggestion = await nativeApi.post<{ category?: string; subcategory?: string }>("/products/ai/suggest-category", { title, details });
      if (requestId !== categorySuggestionRequest.current) return;
      if (!suggestion.category) {
        setCategorySuggestion("");
        return;
      }
      // Only publish the result belonging to the latest title/description request.
      setNewProduct((old) => old.name.trim() === title && old.description.trim() === details
        ? { ...old, category: suggestion.category || "", subcategory: suggestion.subcategory || "" }
        : old);
      setCategorySuggestion(suggestion.subcategory ? suggestion.category + " · " + suggestion.subcategory : suggestion.category);
    } catch {
      if (requestId === categorySuggestionRequest.current) setCategorySuggestion("");
    } finally {
      if (requestId === categorySuggestionRequest.current) setCategorySuggestionBusy(false);
    }
  };
  const productSaveLock = useRef(false);
  const saveNewProduct = async () => {
    if (productSaveLock.current || photoUploadBusy) return;
    productSaveLock.current = true;
    setProductSaveBusy(true);
    setNotice("");
    try {
      const price = Number(newProduct.price);
      const stock = Number(newProduct.stock);
      const cost = newProduct.cost.trim() ? Number(newProduct.cost) : undefined;
      const weightKg = newProduct.weightKg.trim() ? Number(newProduct.weightKg) : undefined;
      if (!newProduct.name.trim() || !Number.isFinite(price) || price < 1 || !Number.isSafeInteger(stock) || stock < 0 || (cost !== undefined && (!Number.isFinite(cost) || cost < 0)) || (weightKg !== undefined && (!Number.isFinite(weightKg) || weightKg < 0)) || (publishOnline && newProduct.imageUrls.length === 0) || newProduct.imageUrls.some((url) => !url.startsWith("https://"))) {
        setNotice(t("invalidNewProduct"));
        return;
      }
      if (publishOnline && !newProduct.category) {
        setNotice(t("marketplaceCategoryPending"));
        return;
      }
      if (publishOnline && newProduct.category) {
        const categories = await nativeApi.get<Array<{ key: string; mediaRules?: { minImages?: number } }>>("/categories");
        const category = categories.find((item) => item.key === newProduct.category);
        if (!category) {
          setNotice(t("marketplaceMediaRulesUnavailable"));
          return;
        }
        const minimum = Number(category.mediaRules?.minImages ?? 1);
        if (newProduct.imageUrls.length < minimum) {
          setNotice(minimum > 5 ? t("marketplaceCategoryNeedsMorePhotos").replace("{count}", String(minimum)) : t("marketplaceCategoryPhotoMinimum").replace("{count}", String(minimum)));
          return;
        }
      }
      await nativeApi.post("/products", {
        name: newProduct.name.trim(),
        description: newProduct.description.trim(),
        basePrice: price,
        stock,
        images: newProduct.imageUrls,
        isAvailable: true,
        availableOnline: publishOnline,
        availableInStore: true,
        productType: "physical",
        ...(publishOnline && newProduct.category ? { category: newProduct.category } : {}),
        ...(publishOnline && newProduct.subcategory ? { subcategory: newProduct.subcategory } : {}),
        ...(weightKg !== undefined ? { weightKg } : {}),
        ...(cost !== undefined ? { costPrice: cost } : {}),
        ...(newProduct.sku.trim() ? { sku: newProduct.sku.trim() } : {}),
        ...(newProduct.barcode.trim() ? { barcode: newProduct.barcode.trim() } : {}),
      });
      setNewProduct({ name: "", description: "", price: "", cost: "", stock: "0", sku: "", barcode: "", imageUrls: [], category: "", subcategory: "", weightKg: "" });
      setPublishOnline(false);
      setCategorySuggestion("");
      setAddProductOpen(false);
      setNotice(t("productCreated"));
      try { await onSaleAccepted(); } catch { setNotice(t("productCreatedRefreshFailed")); }
    } catch (error) {
      const status = typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : 0;
      const detail = error instanceof Error ? error.message : t("productCreateFailed");
      setNotice(status === 403 ? detail + " " + t("checkProductPermission") : detail);
    } finally {
      productSaveLock.current = false;
      setProductSaveBusy(false);
    }
  };
  const addPaymentPart = () => { const amount = Number(paymentAmount); if (!Number.isSafeInteger(amount) || amount <= 0) { setNotice(t("invalidPaymentAmount")); return; } if (amount > payment.balance + payment.change) { setNotice(t("paymentExceedsBalance")); return; } setPaymentParts((old) => [...old, { method, amount }]); setPaymentAmount(""); setNotice(""); };
  useEffect(() => { let active = true; (async () => { const cached = await getScopedMetadata<{locations: StockLocation[]; managedProductIds: number[]}>(scopeKey, "stock-location-options").catch(() => null); if (active && cached) { setStockLocations(cached.locations || []); setManagedProductIds(cached.managedProductIds || []); setLocationStatus(t("savedStockOptions")); } try { const response = await nativeApi.get<{locations?: StockLocation[]; managedProductIds?: number[]}>("/sales/pos/stock/location/sale-options"); const next = { locations: Array.isArray(response.locations) ? response.locations : [], managedProductIds: Array.isArray(response.managedProductIds) ? response.managedProductIds.map(Number) : [] }; if (active) { setStockLocations(next.locations); setManagedProductIds(next.managedProductIds); setStockLocationId((current) => current && next.locations.some((item) => item.id === current) ? current : null); setLocationStatus(t("stockRefreshed")); } await setScopedMetadata(scopeKey, "stock-location-options", next); } catch { if (active) setLocationStatus(cached ? t("offlineStockOptions") : t("stockUnavailable")); } })(); return () => { active = false; }; }, [scopeKey]);
  const requiresStockLocation = cart.some((line) => managedProductIds.includes(Number(line.productId)));
  useEffect(() => {
    let active = true;
    (async () => {
      const cached = await getScopedMetadata<Cashier[]>(scopeKey, "cashiers").catch(() => null);
      const cachedCashiers = await Promise.all((cached || []).map(async (item) => ({
        ...item,
        ...(await secureCredentials.getCashierVerifier(scopeKey, Number(item.userId)).catch(() => null) || { salt: null, pinHash: null }),
      })));
      if (active && cachedCashiers.length) setCashiers(cachedCashiers);
      if (cached?.length) {
        await setScopedMetadata(scopeKey, "cashiers", cached.map(({ salt: _salt, pinHash: _pinHash, ...item }) => item));
      }
      try {
        const response = await nativeApi.get<{ ready?: boolean; cashiers?: Cashier[] }>("/sales/pos/cashiers");
        const incoming = Array.isArray(response.cashiers) ? response.cashiers : [];
        const merged = await Promise.all(incoming.map(async (item) => {
          // A fresh server response with hasPin=false is authoritative: remove any
          // verifier retained from an earlier PIN instead of reviving stale offline credentials.
          if (!item.hasPin) {
            await secureCredentials.clearCashierVerifier(scopeKey, Number(item.userId)).catch(() => {});
            return { ...item, salt: null, pinHash: null };
          }
          if (item.salt && item.pinHash) {
            await secureCredentials.setCashierVerifier(scopeKey, Number(item.userId), { salt: item.salt, pinHash: item.pinHash });
            return item;
          }
          const verifier = await secureCredentials.getCashierVerifier(scopeKey, Number(item.userId)).catch(() => null);
          return { ...item, salt: verifier?.salt ?? null, pinHash: verifier?.pinHash ?? null };
        }));
        // A fresh server list is authoritative for who may operate this till.
        // Remove offline PIN verifiers for users who were deactivated or lost POS access.
        const authorizedIds = new Set(incoming.map((item) => Number(item.userId)));
        await Promise.all(cachedCashiers
          .filter((item) => !authorizedIds.has(Number(item.userId)))
          .map((item) => secureCredentials.clearCashierVerifier(scopeKey, Number(item.userId)).catch(() => {})));
        if (active) { setCashiers(merged); setCashierStatus(response.ready === false ? t("cashierPinDisabled") : t("chooseCashier")); }
        await setScopedMetadata(scopeKey, "cashiers", merged.map(({ salt: _salt, pinHash: _pinHash, ...item }) => item));
      } catch { if (active) setCashierStatus(cachedCashiers.length ? t("offlineCashierList") : t("cashierListUnavailable")); }
    })();
    return () => { active = false; };
  }, [scopeKey, screen, foregroundRefresh]);
  useEffect(() => {
    let active = true;
    setShift(null);
    setShiftStatus(t("checkingShift"));
    setShiftStatusCode("checking");
    if (!cashierUserId || !cashierPinProof) { setShiftStatus(t("selectVerifyCashier")); setShiftStatusCode("none"); return () => { active = false; }; }
    nativeApi.request<{shift?: {id: number; openingFloat: number; expected: number} | null}>("/sales/pos/today?cashierUserId=" + cashierUserId, { headers: { "x-pos-cashier-proof": cashierPinProof } })
      .then((result) => { if (active) { setShift(result.shift || null); setShiftStatusCode(result.shift ? "open" : "none"); setShiftStatus(result.shift ? t("shiftOpen") : t("noOpenShift")); } })
      .catch((error) => { if (active) { setShiftStatusCode("error"); setShiftStatus(error instanceof Error ? error.message : t("unableCheckShift")); } });
    return () => { active = false; };
  }, [cashierUserId, cashierPinProof, scopeKey, screen, foregroundRefresh]);
  useEffect(() => {
    // A role change must not abandon an open shift or proceed while shift
    // status is unknown. Only an explicit "no open shift" response unlocks.
    const locked = Boolean(cashierUserId && cashierPinProof &&
      (shift !== null || shiftStatusCode !== "none"));
    onRoleSwitchLockChange?.(locked);
    return () => onRoleSwitchLockChange?.(false);
  }, [cashierUserId, cashierPinProof, shift, shiftStatusCode, onRoleSwitchLockChange]);
  useEffect(() => {
    let active = true;
    setPendingDebtPayment(null); setDebtCustomerKey(null); setDebtAmount("");
    getScopedMetadata<{operationKey:string;customerKey:string;amount:number;method:PaymentPart["method"]}>(scopeKey, "pending-customer-debt-payment")
      .then((saved) => {
        if (!active || !saved || !saved.operationKey || !saved.customerKey || !Number.isSafeInteger(saved.amount) || saved.amount <= 0 || !methods.includes(saved.method)) return;
        setPendingDebtPayment(saved); setDebtCustomerKey(saved.customerKey); setDebtAmount(String(saved.amount));
        setDebtMethod(saved.method); setDebtStatus(t("pendingCustomerPayment"));
      }).catch(() => {});
    return () => { active = false; };
  }, [scopeKey]);
  const loadCustomerDebts = async () => {
    setDebtBusy(true);
    try {
      const result = await nativeApi.get<{ready?:boolean;customers?:Array<{key:string;name:string;phone?:string|null;owed:number;sales?:Array<{id:number;receiptNumber?:string;balanceDue:number}>}>;suppliers?:Array<{id:number;name:string;phone?:string|null;owed:number}>}>("/sales/pos/debts");
      setDebts(Array.isArray(result.customers) ? result.customers.map((item) => ({ ...item, sales: Array.isArray(item.sales) ? item.sales : [] })) : []);
      setSuppliers(Array.isArray(result.suppliers) ? result.suppliers : []);
      setDebtStatus(result.ready === false ? t("customerDebtDisabled") : t("customerBalances"));
    } catch (error) { setDebtStatus(error instanceof Error ? error.message : t("unableLoadDebts")); }
    finally { setDebtBusy(false); }
  };
  useEffect(() => {
    let active = true;
    setPendingSupplierPayment(null); setSupplierId(null); setSupplierAmount("");
    getScopedMetadata<{operationKey:string;supplierId:number;amount:number;method:PaymentPart["method"]}>(scopeKey, "pending-supplier-debt-payment")
      .then((saved) => {
        if (!active || !saved || !saved.operationKey || !Number.isSafeInteger(saved.supplierId) || saved.supplierId <= 0 || !Number.isSafeInteger(saved.amount) || saved.amount <= 0 || !methods.includes(saved.method)) return;
        setPendingSupplierPayment(saved); setSupplierId(saved.supplierId); setSupplierAmount(String(saved.amount)); setSupplierMethod(saved.method);
        setSupplierStatus(t("pendingSupplierPayment"));
      }).catch(() => {});
    return () => { active = false; };
  }, [scopeKey]);
  const paySupplierDebt = async () => {
    const amount = Number(supplierAmount);
    if (!supplierId || !Number.isSafeInteger(amount) || amount <= 0 || debtBusy) { setSupplierStatus(t("chooseSupplierAmount")); return; }
    if (pendingSupplierPayment) {
      if (pendingSupplierPayment.supplierId !== supplierId || pendingSupplierPayment.amount !== amount || pendingSupplierPayment.method !== supplierMethod) {
        setSupplierStatus(t("unresolvedSupplierPayment"));
        return;
      }
    } else {
      const supplier = suppliers.find((item) => item.id === supplierId);
      if (!supplier || amount > supplier.owed) { setSupplierStatus(t("supplierPaymentLimit")); return; }
    }
    setDebtBusy(true);
    try {
      const operation = pendingSupplierPayment || { operationKey: Crypto.randomUUID(), supplierId, amount, method: supplierMethod };
      setPendingSupplierPayment(operation);
      await setScopedMetadata(scopeKey, "pending-supplier-debt-payment", operation);
      const result = await nativeApi.post<{paid:number;left:number}>("/sales/pos/debts/supplier", {
        supplierId: operation.supplierId, amount: operation.amount, method: operation.method, operationKey: operation.operationKey,
        ...(cashierUserId && cashierUserId !== currentUserId ? {cashierUserId, cashierPinProof} : {}),
      });
      setPendingSupplierPayment(null); setSupplierId(null); setSupplierAmount("");
      await setScopedMetadata(scopeKey, "pending-supplier-debt-payment", null);
      setSupplierStatus(t("supplierPaymentRecorded") + " · TZS " + Number(result.paid).toLocaleString("en-US") + ". " + t("remainingLabel") + ": TZS " + Number(result.left).toLocaleString("en-US") + ".");
      await loadCustomerDebts();
    } catch (error) { setSupplierStatus((error instanceof Error ? error.message : t("unableRecordSupplier")) + " " + t("retrySameDetails")); }
    finally { setDebtBusy(false); }
  };
  const collectCustomerDebt = async () => {
    const amount = Number(debtAmount);
    if (!debtCustomerKey || !Number.isSafeInteger(amount) || amount <= 0 || debtBusy) { setDebtStatus(t("enterCustomerAmount")); return; }
    if (pendingDebtPayment) {
      if (pendingDebtPayment.customerKey !== debtCustomerKey || pendingDebtPayment.amount !== amount || pendingDebtPayment.method !== debtMethod) {
        setDebtStatus(t("unresolvedCustomerPayment"));
        return;
      }
    } else {
      const customer = debts.find((item) => item.key === debtCustomerKey);
      if (!customer || amount > customer.owed) { setDebtStatus(t("customerPaymentLimit")); return; }
    }
    setDebtBusy(true);
    try {
      const operation = pendingDebtPayment || { operationKey: Crypto.randomUUID(), customerKey: debtCustomerKey, amount, method: debtMethod };
      setPendingDebtPayment(operation);
      // Persist before the network request: a timeout or process death must replay
      // the exact same operation key and payload after the app restarts.
      await setScopedMetadata(scopeKey, "pending-customer-debt-payment", operation);
      const result = await nativeApi.post<{paid:number;left:number}>("/sales/pos/debts/customer", {
        customerKey: operation.customerKey, amount: operation.amount, method: operation.method, operationKey: operation.operationKey,
        ...(cashierUserId && cashierUserId !== currentUserId ? {cashierUserId, cashierPinProof} : {}),
      });
      setDebtAmount("");
      setDebtCustomerKey(null);
      setPendingDebtPayment(null);
      await setScopedMetadata(scopeKey, "pending-customer-debt-payment", null);
      setDebtStatus(t("customerPaymentReceived") + " TZS " + Number(result.paid).toLocaleString("en-US") + ". " + t("remainingCustomerDebt") + ": TZS " + Number(result.left).toLocaleString("en-US") + ".");
      await loadCustomerDebts();
    } catch (error) { setDebtStatus((error instanceof Error ? error.message : t("unableRecordCustomer")) + " " + t("retrySameDetailsCheck")); }
    finally { setDebtBusy(false); }
  };
  const openCashierShift = async () => {
    if (!cashierUserId || !cashierPinProof || shiftBusy) return;
    const amount = Number(shiftFloat);
    if (!Number.isSafeInteger(amount) || amount < 0) { setShiftStatus(t("validOpeningFloat")); return; }
    setShiftBusy(true);
    try {
      const result = await nativeApi.post<{id: number; openingFloat: number; expected: number}>("/sales/pos/shifts/open", { openingFloat: amount, cashierUserId, cashierPinProof });
      setShift(result); setShiftStatusCode("open"); setShiftStatus(t("shiftOpened"));
    } catch (error) { setShiftStatus(error instanceof Error ? error.message : t("unableOpenShift")); }
    finally { setShiftBusy(false); }
  };
  const closeCashierShift = async () => {
    if (!cashierUserId || !cashierPinProof || !shift || shiftBusy) return;
    const amount = Number(countedCash);
    if (!/^\d+$/.test(countedCash) || !Number.isSafeInteger(amount)) { setShiftStatus(t("enterCountedCash")); return; }
    setShiftBusy(true);
    try {
      const result = await nativeApi.post<{expected: number; counted: number; difference: number}>("/sales/pos/shifts/close", { countedCash: amount, cashierUserId, cashierPinProof });
      setShift(null); setShiftStatusCode("none"); setShiftStatus(t("shiftClosed") + " " + t("expectedDrawer") + " TZS " + result.expected.toLocaleString("en-US") + "; " + t("change") + " TZS " + result.difference.toLocaleString("en-US") + ".");
      setCountedCash("");
    } catch (error) { setShiftStatus(error instanceof Error ? error.message : t("unableCloseShift")); }
    finally { setShiftBusy(false); }
  };
  const verifyCashierPin = async () => {
    if (!selectedCashier || !/^\d{4}$/.test(cashierPin)) { setCashierStatus(t("enterFourDigitPin")); return; }
    if (!selectedCashier.salt || !selectedCashier.pinHash) {
      if (Number(selectedCashier.userId) !== Number(currentUserId)) { setCashierStatus(t("cashierOwnPin")); return; }
      try {
        const response = await nativeApi.post<{ salt?: string; pinHash?: string }>(`/sales/pos/cashiers/${selectedCashier.userId}/pin`, { pin: cashierPin });
        if (!response.salt || !response.pinHash) { setCashierStatus(t("unusablePinVerifier")); return; }
        const updated = { ...selectedCashier, hasPin: true, salt: response.salt, pinHash: response.pinHash };
        await secureCredentials.setCashierVerifier(scopeKey, updated.userId, { salt: response.salt, pinHash: response.pinHash });
        const next = cashiers.map((item) => item.userId === updated.userId ? updated : item);
        setCashiers(next);
        await setScopedMetadata(scopeKey, "cashiers", next.map(({ salt: _salt, pinHash: _pinHash, ...item }) => item));
        setCashierUserId(updated.userId);
        setCashierPinProof(response.pinHash);
        setCashierStatus(updated.name + " · " + t("cashierPinSaved"));
        setSelectedCashier(null); setCashierPin("");
      } catch (error) { setCashierStatus(error instanceof Error ? error.message : t("unableSavePin")); }
      return;
    }
    const proof = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, selectedCashier.salt + cashierPin);
    if (proof.toLowerCase() !== selectedCashier.pinHash.toLowerCase()) { setCashierPin(""); setCashierStatus(t("incorrectPin")); return; }
    setCashierUserId(selectedCashier.userId);
    setCashierPinProof(selectedCashier.pinHash);
    setCashierStatus(selectedCashier.name + " " + t("cashierOnDutyNow"));
    setSelectedCashier(null); setCashierPin("");
  };
  React.useEffect(() => { let active = true; setPendingSale(null); setFailedQueuedSales([]); listQueuedSales(scopeKey).then((entries) => { if (active) { const failed = entries.filter((entry) => entry.status === "failed"); setFailedQueuedSales(failed); setFailedQueueCount(failed.length); const first = entries.find((entry) => entry.status === "waiting"); if (first) setPendingSale({ clientSaleId: first.clientSaleId, body: first.body }); } }).catch(() => {}); return () => { active = false; }; }, [scopeKey]);
  const add = (product: PosProduct) => { try { setCart((old) => addCartLine(product, 1, old)); setNotice(""); } catch (e) { setNotice(e instanceof Error ? e.message : t("cannotAddItem")); } };
  const openBarcodeScanner = async () => {
    scanLock.current = false;
    if (!cameraPermission?.granted) {
      const permission = await requestCameraPermission();
      if (!permission.granted) { setNotice(t("cameraPermissionDenied")); return; }
    }
    setScannerVisible(true);
  };
  const handleBarcodeScanned = ({ data }: { data: string }) => {
    if (scanLock.current || !data) return;
    scanLock.current = true;
    const matched = products.find((product) => product.barcode === data || product.sku === data);
    setProductQuery(data);
    setSelectedCategory("All");
    setScannerVisible(false);
    setTorchEnabled(false);
    if (matched) {
      add(matched);
    } else {
      setNotice(t("barcodeNotFound") + " " + data);
    }
  };
  const changeQuantity = (line: CartLine, delta: number) => {
    const quantity = line.quantity + delta;
    if (quantity <= 0) { setCart((old) => old.filter((item) => item.productId !== line.productId)); return; }
    if (quantity > line.stock) { setNotice(t("insufficientStock")); return; }
    setCart((old) => old.map((item) => item.productId === line.productId ? { ...item, quantity } : item));
    setNotice("");
  };
  const sendPending = async (sale: { clientSaleId: string; body: Record<string, unknown> }) => {
    if (busy) return;
    // Reject malformed local rows before any network request.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sale.clientSaleId) ||
        typeof sale.body.clientSaleId !== "string" ||
        sale.body.clientSaleId.toLowerCase() !== sale.clientSaleId.toLowerCase()) {
      setNotice(t("localIdentityFail"));
      return;
    }
    setBusy(true); setNotice(t("sendingSavedSale"));
    try {
      const result = await nativeApi.post<Record<string, unknown>>("/sales", sale.body);
      let receiptDetail: PosReceipt | null = null;
      const acceptedId = result.id;
      if (typeof acceptedId === "number" || (typeof acceptedId === "string" && acceptedId.trim())) {
        try { receiptDetail = await nativeApi.get<PosReceipt>("/sales/" + encodeURIComponent(String(acceptedId))); }
        catch { receiptDetail = result as PosReceipt; }
      }
      const acknowledged = await acknowledgeSale(scopeKey, sale.clientSaleId);
      if (!acknowledged) {
        // The server accepted the idempotent sale, but local queue removal did not
        // confirm exactly one deleted row. Keep the original ID for safe replay.
        const remaining = await listQueuedSales(scopeKey);
        const failed = remaining.filter((entry) => entry.status === "failed");
        setFailedQueuedSales(failed);
        setFailedQueueCount(failed.length);
        setPendingSale(sale);
        setNotice(t("saleAcceptedCleanup"));
        onSaleAccepted();
        return;
      }
      const remaining = await listQueuedSales(scopeKey);
      const failed = remaining.filter((entry) => entry.status === "failed");
      const nextWaiting = remaining.find((entry) => entry.status === "waiting");
      setFailedQueuedSales(failed);
      setFailedQueueCount(failed.length);
      setPendingSale(nextWaiting ? { clientSaleId: nextWaiting.clientSaleId, body: nextWaiting.body } : null);
      setCart([]); setCustomerName(""); setCustomerPhone(""); setDiscount("0"); setPaymentParts([]); setPaymentAmount(""); setSaleType("paid");
      // Never offer a printable/shareable receipt from a partial POST response.
      // The authoritative detail endpoint must return line items and a valid total.
      const completeReceipt = receiptDetail &&
        Array.isArray(receiptDetail.items) &&
        receiptDetail.items.length > 0 &&
        typeof receiptDetail.total === "number" &&
        Number.isFinite(receiptDetail.total) &&
        (typeof receiptDetail.receiptNumber === "string" || typeof receiptDetail.id === "number" || typeof receiptDetail.id === "string")
        ? receiptDetail
        : null;
      setAcceptedReceipt(completeReceipt);
      setNotice(t("saleAcceptedReceipt") + " " + String(result.receiptNumber || result.id || t("recordedFallback")) + "." +
        (!completeReceipt ? " " + t("receiptDetailsUnavailable") : "") +
        (nextWaiting ? " " + t("anotherSavedSaleWaiting") : ""));
      onSaleAccepted();
    } catch (e) {
      const status = typeof e === "object" && e !== null && "status" in e ? Number((e as { status?: unknown }).status) : 0;
      if (status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429) {
        await markSaleFailed(scopeKey, sale.clientSaleId, e instanceof Error ? e.message : t("saleRejectedByServer"));
        const rejected = (await listQueuedSales(scopeKey)).filter((entry) => entry.status === "failed");
        setFailedQueuedSales(rejected);
        setFailedQueueCount(rejected.length);
        setPendingSale(null);
        setNotice(t("reviewRejectedSale"));
      } else { setPendingSale(sale); setNotice(t("saleStillSaved") + " " + (e instanceof Error ? e.message : "")); }
    }
    finally { setBusy(false); }
  };
  const submit = async () => {
    if (busy || !cart.length || !validDiscount || pendingSale) return;
    if (saleType !== "paid" && (!customerName.trim() || !customerPhone.trim())) { setNotice(t("customerPhoneRequired")); return; }
    if (saleType !== "paid" && (payment.balance <= 0 || payment.change > 0)) { setNotice(t("creditCodBalanceRule")); return; }
    try {
      if (requiresStockLocation && (!stockLocationId || !stockLocations.some((location) => location.id === stockLocationId))) { setNotice(t("chooseActiveStock")); return; }
      const payload = buildSalePayload({ clientSaleId: saleId(), cart, discountAmount: discountValue, payments: paymentParts, customerName, customerPhone, credit: saleType === "credit", cod: saleType === "cod", ...(requiresStockLocation ? { stockLocationId, requiresStockLocation: true } : {}), ...(cashierUserId && cashierPinProof ? { cashierUserId, cashierPinProof } : {}) });
      const sale = { clientSaleId: String(payload.clientSaleId), body: payload };
      await enqueueSale({ clientSaleId: sale.clientSaleId, scopeKey, body: payload as Record<string, unknown> & { clientSaleId: string }, createdAt: new Date().toISOString(), status: "waiting", error: null });
      setPendingSale(sale);
      await sendPending(sale);
    } catch (e) { setNotice(e instanceof Error ? e.message : t("unableSaveLocally")); }
  };
  return <View style={[styles.wrap, isTablet && styles.tabletLayout]}><ScrollView style={[styles.scroller, isTablet && styles.tabletScroller]} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.heading}>{screen === "products" ? t("products") : screen === "cart" ? t("cart") + " (" + cart.reduce((sum, line) => sum + line.quantity, 0) + " " + t("items") + ")" : screen === "shift" ? t("shift") : t("more")}</Text>
    <Text style={styles.sub}>{screen === "products" ? t("catalogueSubtitle") : screen === "cart" ? t("checkoutSubtitle") : screen === "shift" ? t("shiftSubtitle") : t("businessSettings")}</Text>
    {screen !== "products" && <Text style={styles.meta}>{locationStatus}</Text>}
    {(screen === "cart" || screen === "shift") && <View style={styles.panel}><Text style={styles.name}>{t("cashierOnDuty")}</Text><Text style={styles.meta}>{cashierStatus}</Text>{!cashierPinProof && cashiers.map((item) => <TouchableOpacity key={item.userId} disabled={busy || !!pendingSale || ((!item.salt || !item.pinHash) && Number(item.userId) !== Number(currentUserId))} style={styles.line} onPress={() => { setSelectedCashier(item); setCashierPin(""); }}><Text style={styles.name}>{item.name}{item.owner ? " · " + t("owner") : ""}</Text><Text style={styles.meta}>{item.hasPin ? t("pinSet") : t("pinNotSet")}</Text></TouchableOpacity>)}{selectedCashier && <><Text style={styles.meta}>{t("pinFor")} {selectedCashier.name}</Text><TextInput style={styles.input} value={cashierPin} onChangeText={(value) => setCashierPin(value.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad" secureTextEntry maxLength={4} placeholder={t("cashierPin")}/><TouchableOpacity style={styles.addPayment} disabled={busy || cashierPin.length !== 4} onPress={verifyCashierPin}><Text style={styles.addPaymentText}>{t("verifyCashier")}</Text></TouchableOpacity></>}{cashierPinProof && <TouchableOpacity disabled={shiftBusy || shift !== null || shiftStatusCode !== "none"} onPress={() => { if (shiftBusy || shift !== null || shiftStatus !== t("noOpenShift")) return; setCashierUserId(null); setCashierPinProof(null); setShiftStatusCode("none"); setCashierStatus(t("chooseCashier")); }}><Text style={styles.removeText}>{t("changeCashier")}</Text></TouchableOpacity>}{cashierPinProof && shift !== null && <Text style={styles.meta}>{t("closeShiftBeforeChangingCashier")}</Text>}{cashierPinProof && shift === null && shiftStatus !== t("noOpenShift") && <Text style={styles.meta}>{t("cashierChangesLocked")}</Text>}</View>}
    {screen === "shift" && <View style={styles.panel}>
      <Text style={styles.name}>{t("cashierShift")}</Text>
      <Text style={styles.meta}>{shiftStatus}</Text>
      {cashierPinProof && (shift ? <>
        <Text style={styles.meta}>{t("openingFloatLabel")} TZS {shift.openingFloat.toLocaleString("en-US")}</Text>
        <Text style={styles.meta}>{t("expectedDrawer")} TZS {shift.expected.toLocaleString("en-US")}</Text>
        <TextInput style={styles.input} value={countedCash} onChangeText={setCountedCash} keyboardType="number-pad" placeholder={t("countedCash")} editable={!shiftBusy}/>
        <TouchableOpacity style={styles.addPayment} disabled={shiftBusy || !countedCash} onPress={closeCashierShift}><Text style={styles.addPaymentText}>{shiftBusy ? t("pleaseWait") : t("closeShift")}</Text></TouchableOpacity>
      </> : <>
        <TextInput style={styles.input} value={shiftFloat} onChangeText={setShiftFloat} keyboardType="number-pad" placeholder={t("openingFloat")} editable={!shiftBusy}/>
        <TouchableOpacity style={styles.addPayment} disabled={shiftBusy} onPress={openCashierShift}><Text style={styles.addPaymentText}>{shiftBusy ? "Please wait…" : t("openShift")}</Text></TouchableOpacity>
      </>)}
    </View>}
    {screen === "more" && <View style={styles.panel}>
      <Text style={styles.name}>{t("customerDebt")}</Text>
      <Text style={styles.meta}>{debtStatus}</Text>
      <TouchableOpacity style={styles.addPayment} disabled={debtBusy} onPress={loadCustomerDebts}><Text style={styles.addPaymentText}>{debtBusy ? t("pleaseWait") : t("refreshDebts")}</Text></TouchableOpacity>
      {debts.map((customer) => <TouchableOpacity key={customer.key} disabled={debtBusy || !!pendingDebtPayment} onPress={() => { setDebtCustomerKey(customer.key); setDebtAmount(String(customer.owed)); }} style={[styles.line, debtCustomerKey === customer.key && styles.chipActive]}>
        <View style={styles.flex}><Text style={styles.name}>{customer.name}</Text><Text style={styles.meta}>{customer.phone || t("noPhone")} · {customer.sales?.length || 0} {t("unpaidReceipts")}</Text></View>
        <Text style={styles.price}>TZS {Number(customer.owed).toLocaleString("en-US")}</Text>
      </TouchableOpacity>)}
      {debtCustomerKey && <>
        <TextInput style={styles.input} value={debtAmount} onChangeText={setDebtAmount} keyboardType="number-pad" placeholder={t("amountReceived")} editable={!debtBusy && !pendingDebtPayment}/>
        <View style={styles.methods}>{methods.map((item) => <TouchableOpacity key={item} disabled={debtBusy || !!pendingDebtPayment} onPress={() => setDebtMethod(item)} style={[styles.chip, debtMethod === item && styles.chipActive]}><Text style={[styles.chipText, debtMethod === item && styles.chipTextActive]}>{item.replace(/_/g," ")}</Text></TouchableOpacity>)}</View>
        <TouchableOpacity style={styles.submit} disabled={debtBusy} onPress={collectCustomerDebt}><Text style={styles.submitText}>{debtBusy ? t("processing") : pendingDebtPayment ? t("retryCustomerPayment") : t("recordCustomerPayment")}</Text></TouchableOpacity>
      </>}
    </View>}
    {screen === "more" && <View style={styles.panel}>
      <Text style={styles.name}>{t("supplierDebt")}</Text>
      <Text style={styles.meta}>{supplierStatus}</Text>
      {suppliers.map((supplier) => <TouchableOpacity key={supplier.id} disabled={debtBusy || !!pendingSupplierPayment} onPress={() => { setSupplierId(supplier.id); setSupplierAmount(String(supplier.owed)); }} style={[styles.line, supplierId === supplier.id && styles.chipActive]}>
        <View style={styles.flex}><Text style={styles.name}>{supplier.name}</Text><Text style={styles.meta}>{supplier.phone || "No phone"}</Text></View>
        <Text style={styles.price}>TZS {Number(supplier.owed).toLocaleString("en-US")}</Text>
      </TouchableOpacity>)}
      {supplierId !== null && <>
        <TextInput style={styles.input} value={supplierAmount} onChangeText={setSupplierAmount} keyboardType="number-pad" placeholder={t("amountPaid")} editable={!debtBusy && !pendingSupplierPayment}/>
        <View style={styles.methods}>{methods.map((item) => <TouchableOpacity key={item} disabled={debtBusy || !!pendingSupplierPayment} onPress={() => setSupplierMethod(item)} style={[styles.chip, supplierMethod === item && styles.chipActive]}><Text style={[styles.chipText, supplierMethod === item && styles.chipTextActive]}>{item.replace(/_/g," ")}</Text></TouchableOpacity>)}</View>
        <TouchableOpacity style={styles.submit} disabled={debtBusy} onPress={paySupplierDebt}><Text style={styles.submitText}>{debtBusy ? t("processing") : pendingSupplierPayment ? t("retrySupplierPayment") : t("recordSupplierPayment")}</Text></TouchableOpacity>
      </>}
      {!suppliers.length && <Text style={styles.meta}>{t("noSupplierBalances")}</Text>}
    </View>}
    {screen === "products" && <>
    <View style={styles.catalogueActions}><Text style={styles.sectionLabel}>{t("findProducts")}</Text><TouchableOpacity style={styles.addProductButton} onPress={() => { setAddProductOpen((value) => !value); setNotice(""); }}><Text style={styles.addProductButtonText}>{addProductOpen ? t("cancel") : "＋ " + t("addProduct")}</Text></TouchableOpacity></View>
    {!addProductOpen && !!notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}{addProductOpen ? <View style={styles.productForm}>
      <View style={styles.formHeader}>
        <View style={styles.formHeaderCopy}>
          <Text style={styles.formEyebrow}>KENTEXA POS</Text>
          <Text style={styles.formTitle}>{t("newProduct")}</Text>
          <Text style={styles.formIntro}>Add the essentials first. You can add identifiers and photos afterwards.</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t("cancel")} style={styles.formClose} onPress={() => setAddProductOpen(false)}><Text style={styles.formCloseText}>×</Text></TouchableOpacity>
      </View>
      <View style={styles.formSection}>
        <View style={styles.formSectionHead}><Text style={styles.formSectionNumber}>01</Text><View style={styles.formSectionCopy}><Text style={styles.formSectionTitle}>{t("productBasics")}</Text><Text style={styles.formHelper}>Name your product so your team can find it quickly.</Text></View></View>
        <Text style={styles.fieldLabel}>{t("productName")} *</Text>
        <TextInput style={styles.fieldInput} value={newProduct.name} onChangeText={(value) => { categorySuggestionRequest.current += 1; setCategorySuggestionBusy(false); setCategorySuggestion(""); setNewProduct((old) => ({ ...old, name: value, category: "", subcategory: "" })); }} placeholder="e.g. Wireless headphones" placeholderTextColor="#98A2B3" returnKeyType="next" onEndEditing={() => void suggestProductCategory()} />
        <Text style={styles.fieldLabel}>{t("productDescriptionOptional")}</Text>
        <TextInput style={[styles.fieldInput, styles.descriptionInput]} value={newProduct.description} onChangeText={(value) => { categorySuggestionRequest.current += 1; setCategorySuggestionBusy(false); setCategorySuggestion(""); setNewProduct((old) => ({ ...old, description: value, category: "", subcategory: "" })); }} placeholder="Add details customers or staff should know" placeholderTextColor="#98A2B3" multiline textAlignVertical="top" onEndEditing={() => void suggestProductCategory()} />
      </View>
      <View style={styles.formSection}>
        <View style={styles.formSectionHead}><Text style={styles.formSectionNumber}>02</Text><View style={styles.formSectionCopy}><Text style={styles.formSectionTitle}>{t("productPricingStock")}</Text><Text style={styles.formHelper}>Set the selling price and starting inventory.</Text></View></View>
        <View style={styles.formFieldRow}>
          <View style={styles.formFieldHalf}><Text style={styles.fieldLabel}>{t("sellingPrice")} *</Text><TextInput style={styles.fieldInput} value={newProduct.price} onChangeText={(value) => setNewProduct((old) => ({ ...old, price: value }))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor="#98A2B3" /></View>
          <View style={styles.formFieldHalf}><Text style={styles.fieldLabel}>{t("costPriceOptional")}</Text><TextInput style={styles.fieldInput} value={newProduct.cost} onChangeText={(value) => setNewProduct((old) => ({ ...old, cost: value }))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor="#98A2B3" /></View>
        </View>
        <View style={styles.formFieldRow}>
          <View style={styles.formFieldHalf}><Text style={styles.fieldLabel}>{t("openingStock")} *</Text><TextInput style={styles.fieldInput} value={newProduct.stock} onChangeText={(value) => setNewProduct((old) => ({ ...old, stock: value }))} keyboardType="number-pad" placeholder="0" placeholderTextColor="#98A2B3" /></View>
          <View style={styles.formFieldHalf}><Text style={styles.fieldLabel}>{t("weightKgOptional")}</Text><TextInput style={styles.fieldInput} value={newProduct.weightKg} onChangeText={(value) => setNewProduct((old) => ({ ...old, weightKg: value }))} keyboardType="decimal-pad" placeholder="kg" placeholderTextColor="#98A2B3" /></View>
        </View>
        <Text style={styles.formHelper}>All prices are in Tanzanian shillings (TZS).</Text>
      </View>
      <View style={styles.formSection}>
        <View style={styles.formSectionHead}><Text style={styles.formSectionNumber}>03</Text><View style={styles.formSectionCopy}><Text style={styles.formSectionTitle}>{t("productIdentifiers")}</Text><Text style={styles.formHelper}>Optional codes for scanning and stock tracking.</Text></View></View>
        <Text style={styles.fieldLabel}>{t("skuOptional")}</Text>
        <TextInput style={styles.fieldInput} value={newProduct.sku} onChangeText={(value) => setNewProduct((old) => ({ ...old, sku: value }))} placeholder="e.g. BIS-001" placeholderTextColor="#98A2B3" autoCapitalize="characters" />
        <Text style={styles.fieldLabel}>{t("barcodeOptional")}</Text>
        <TextInput style={styles.fieldInput} value={newProduct.barcode} onChangeText={(value) => setNewProduct((old) => ({ ...old, barcode: value }))} placeholder="Scan or enter barcode" placeholderTextColor="#98A2B3" />
      </View>
      <View style={styles.formSection}>
        <View style={styles.formSectionHead}><Text style={styles.formSectionNumber}>04</Text><View style={styles.formSectionCopy}><Text style={styles.formSectionTitle}>{t("productPhotos")}</Text><Text style={styles.formHelper}>{publishOnline ? t("productPhotoRequired") : t("photoOptionalForPos")}</Text></View></View>
        <View style={styles.photoDropArea}>
          {newProduct.imageUrls.length ? <View style={styles.productPhotoGrid}>{newProduct.imageUrls.map((url, index) => <View key={index} style={styles.productPhotoTile}><Image source={{ uri: url }} style={styles.productPhotoPreview} resizeMode="cover" /><TouchableOpacity accessibilityRole="button" accessibilityLabel={t("remove")} style={styles.removeProductPhoto} onPress={() => setNewProduct((old) => ({ ...old, imageUrls: old.imageUrls.filter((_, photoIndex) => photoIndex !== index) }))}><Text style={styles.removeProductPhotoText}>×</Text></TouchableOpacity></View>)}</View> : <View style={styles.photoEmpty}><Text style={styles.photoEmptyIcon}>▧</Text><Text style={styles.photoEmptyTitle}>No photos added</Text><Text style={styles.formHelper}>Add up to five clear product photos.</Text></View>}
          <View style={styles.formFieldRow}>
            <TouchableOpacity style={styles.photoPrimaryAction} onPress={chooseProductPhoto} disabled={productSaveBusy || photoUploadBusy}><Text style={styles.photoPrimaryText}>{photoUploadBusy ? t("uploadingPhoto") : t("chooseProductPhoto")}</Text></TouchableOpacity>
            <TouchableOpacity style={styles.photoSecondaryAction} onPress={captureProductPhoto} disabled={productSaveBusy || photoUploadBusy}><Text style={styles.photoSecondaryText}>{t("takeProductPhoto")}</Text></TouchableOpacity>
          </View>
          <Text style={styles.photoCount}>{newProduct.imageUrls.length} / 5 photos</Text>
        </View>
        {photoUploadBusy ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{t("uploadingPhoto")}</Text> : null}
      </View>
      <View style={styles.formSection}>
        <TouchableOpacity activeOpacity={0.85} accessibilityRole="switch" accessibilityState={{ checked: publishOnline }} style={styles.marketplaceToggleRow} onPress={() => { const next = !publishOnline; setPublishOnline(next); if (next) void suggestProductCategory(true); else { categorySuggestionRequest.current += 1; setCategorySuggestionBusy(false); setCategorySuggestion(""); setNewProduct((old) => ({ ...old, category: "", subcategory: "" })); } }}>
          <View style={styles.formSectionCopy}><Text style={styles.formSectionTitle}>{t("publishToMarketplace")}</Text><Text style={styles.formHelper}>{publishOnline ? t("marketplacePublishHint") : t("posOnlyProductHint")}</Text></View>
          <View style={[styles.toggleTrack, publishOnline && styles.toggleTrackActive]}><View style={[styles.toggleThumb, publishOnline && styles.toggleThumbActive]} /></View>
        </TouchableOpacity>
        {publishOnline ? <View style={styles.marketplaceExpanded}>
          <Text style={styles.marketplaceExpandedTitle}>Marketplace listing setup</Text>
          <Text style={styles.formHelper}>Kentexa uses its category and location services. Delivery charges are calculated by Kentexa Logistics at checkout.</Text>
          {newProduct.name.trim().length < 3 ? <Text style={styles.marketplaceStatus}>Enter a product name above to get an AI category suggestion.</Text> : categorySuggestionBusy ? <Text accessibilityLiveRegion="polite" style={styles.marketplaceStatus}>Finding the best Kentexa category…</Text> : categorySuggestion ? <View style={styles.categorySuggestion}><Text style={styles.categorySuggestionLabel}>{t("suggestedCategory")}</Text><Text style={styles.categorySuggestionValue}>{categorySuggestion}</Text></View> : <View style={styles.categorySuggestion}><Text style={styles.categorySuggestionLabel}>Category suggestion unavailable</Text><Text style={styles.formHelper}>Check your connection and try the category suggestion again.</Text><TouchableOpacity style={styles.retryCategoryButton} onPress={() => void suggestProductCategory(true)}><Text style={styles.retryCategoryText}>Try again</Text></TouchableOpacity></View>}
        </View> : null}
      </View>
      {productPhotoCameraOpen ? <View style={styles.scannerPanel}><CameraView ref={productCameraRef} style={styles.cameraPreview} facing="back" /><View style={styles.scannerActions}><TouchableOpacity style={styles.scannerAction} disabled={productSaveBusy || photoUploadBusy} onPress={takeAndUploadProductPhoto}><Text style={styles.scannerActionText}>{photoUploadBusy ? t("uploadingPhoto") : t("captureAndUpload")}</Text></TouchableOpacity><TouchableOpacity style={styles.scannerClose} onPress={() => setProductPhotoCameraOpen(false)}><Text style={styles.scannerCloseText}>{t("closeScanner")}</Text></TouchableOpacity></View></View> : null}
      {!!notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}
      <TouchableOpacity style={[styles.formSaveButton, (productSaveBusy || photoUploadBusy) && styles.disabled]} disabled={productSaveBusy || photoUploadBusy} onPress={saveNewProduct}><Text style={styles.formSaveText}>{productSaveBusy ? t("processing") : photoUploadBusy ? t("uploadingPhoto") : t("saveProduct")}</Text></TouchableOpacity>
      <Text style={styles.formFooterNote}>Your product is saved to your Kentexa business inventory.</Text>
    </View> : null}
    <View style={styles.searchRow}>
      <TextInput style={[styles.input, styles.searchInput]} value={productQuery} onChangeText={setProductQuery} placeholder={t("searchProducts")} autoCapitalize="none" />
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={t("scanBarcode")} style={styles.scanButton} onPress={openBarcodeScanner}>
        <Text style={styles.scanButtonText}>▥</Text>
      </TouchableOpacity>
    </View>
    {scannerVisible && screen === "products" ? <View style={styles.scannerPanel}>
      <CameraView style={styles.cameraPreview} facing="back" enableTorch={torchEnabled}
        barcodeScannerSettings={{ barcodeTypes: ["ean13","ean8","upc_a","upc_e","code128","code39","qr"] }}
        onBarcodeScanned={handleBarcodeScanned} />
      <View style={styles.scannerActions}>
        <Text style={styles.scannerHint}>{t("alignBarcode")}</Text>
        <TouchableOpacity style={styles.scannerAction} onPress={() => setTorchEnabled((value) => !value)}>
          <Text style={styles.scannerActionText}>{torchEnabled ? t("torchOff") : t("torchOn")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.scannerClose} onPress={() => { setScannerVisible(false); setTorchEnabled(false); scanLock.current = false; }}>
          <Text style={styles.scannerCloseText}>{t("closeScanner")}</Text>
        </TouchableOpacity>
      </View>
    </View> : null}
    {normalizedQuery ? <Text style={styles.resultCount}>{visibleProducts.length} {t("matchingProducts")}</Text> : <View style={styles.searchEmpty}><Text style={styles.searchEmptyTitle}>{t("searchToFind")}</Text><Text style={styles.searchEmptyText}>{t("searchToFindBody")}</Text></View>}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
      {productCategories.map((category) => <TouchableOpacity key={category} onPress={() => setSelectedCategory(category)} style={[styles.categoryChip, selectedCategory === category && styles.categoryChipActive]}>
        <Text style={[styles.categoryText, selectedCategory === category && styles.categoryTextActive]}>{category === "All" ? t("all") : category}</Text>
      </TouchableOpacity>)}
    </ScrollView>
    {normalizedQuery ? <View style={styles.productGrid}>
    {visibleProducts.map((p) => <TouchableOpacity key={p.id} style={[styles.product, { width: productCardWidth }]} disabled={busy || !!pendingSale || p.stock < 1} onPress={() => add(p)}>
      {p.image ? <Image source={{uri:p.image}} style={styles.productImage} resizeMode="cover" /> : <View style={styles.productImageFallback}><Text style={styles.productImageFallbackText}>K</Text></View>}
      <Text style={styles.name} numberOfLines={2}>{p.name}</Text>
      <Text style={styles.meta}>{t("stock")}: {p.stock} · {p.sku || t("noSku")}</Text>
      <View style={styles.productFooter}><Text style={styles.price}>TZS {p.price.toLocaleString("en-US")}</Text><View style={styles.addIcon}><Text style={styles.addIconText}>＋</Text></View></View>
    </TouchableOpacity>)}
    </View> : null}
    {normalizedQuery && visibleProducts.length === 0 ? <View style={styles.noResults}><Text style={styles.noResultsTitle}>{t("noMatchingProducts")}</Text><Text style={styles.meta}>{t("tryAnotherSearch")}</Text></View> : null}
    </>}
    {screen === "cart" && <>
    {failedQueueCount > 0 && <View style={styles.panel}><Text style={styles.heading}>{t("rejectedSales")}</Text><Text style={styles.meta}>{t("rejectedSalesBody")}</Text>{failedQueuedSales.map((sale) => <View key={sale.clientSaleId} style={styles.failedSale}><Text style={styles.name}>{t("saleLabel")} {sale.clientSaleId}</Text><Text style={styles.error}>{sale.error || t("serverRejectedSale")}</Text><Text style={styles.meta}>{t("savedLabel")} {new Date(sale.createdAt).toLocaleString()}</Text></View>)}</View>}
    <View style={styles.panel}><Text style={styles.heading}>{t("cartHeading")} ({cart.reduce((sum, line) => sum + line.quantity, 0)} {t("itemCount")})</Text>
      {cart.map((line) => <View key={line.productId} style={styles.line}>
        <View style={styles.flex}><Text style={styles.name}>{line.name}</Text><Text style={styles.meta}>TZS {(line.unitPrice * line.quantity).toLocaleString("en-US")}</Text></View>
        <View style={styles.quantity}><TouchableOpacity accessibilityLabel={"Decrease " + line.name} style={styles.qtyButton} disabled={busy || !!pendingSale} onPress={() => changeQuantity(line, -1)}><Text style={styles.qtyText}>−</Text></TouchableOpacity><Text style={styles.qtyValue}>{line.quantity}</Text><TouchableOpacity accessibilityLabel={"Increase " + line.name} disabled={line.quantity >= line.stock || busy || !!pendingSale} style={styles.qtyButton} onPress={() => changeQuantity(line, 1)}><Text style={styles.qtyText}>+</Text></TouchableOpacity></View>
      </View>)}
      <TextInput style={styles.input} editable={!busy && !pendingSale} keyboardType="decimal-pad" value={discount} onChangeText={setDiscount} placeholder={t("discount")} />
      {!validDiscount && <Text style={styles.error}>{t("invalidDiscount")}</Text>}
      <Text style={styles.meta}>{t("saleType")}</Text><View style={styles.methods}>{(["paid","credit","cod"] as const).map((type) => <TouchableOpacity key={type} disabled={busy || !!pendingSale} onPress={() => setSaleType(type)} style={[styles.chip, saleType === type && styles.chipActive]}><Text style={[styles.chipText, saleType === type && styles.chipTextActive]}>{type === "paid" ? t("paidInFull") : type === "credit" ? t("credit") : t("cod")}</Text></TouchableOpacity>)}</View>
      <TextInput style={styles.input} editable={!busy && !pendingSale} value={customerName} onChangeText={setCustomerName} placeholder={saleType === "paid" ? t("customerName") : t("customerName")} />
      <TextInput style={styles.input} editable={!busy && !pendingSale} value={customerPhone} onChangeText={setCustomerPhone} keyboardType="phone-pad" placeholder={saleType === "paid" ? t("customerPhone") : t("customerPhone")} />
      {pendingSale && <TouchableOpacity disabled={busy} onPress={() => sendPending(pendingSale)} style={styles.retry}><Text style={styles.retryText}>{busy ? t("processing") : t("retrySavedSale")}</Text></TouchableOpacity>}
      {requiresStockLocation && <View style={styles.panel}><Text style={styles.name}>{t("stockLocation")}</Text><Text style={styles.meta}>{t("stockLocationHelp")}</Text>{stockLocations.map((location) => <TouchableOpacity key={location.id} disabled={busy || !!pendingSale} onPress={() => setStockLocationId(location.id)} style={[styles.line, stockLocationId === location.id && styles.chipActive]}><Text style={styles.name}>{location.label}</Text><Text style={styles.meta}>{stockLocationId === location.id ? t("selected") : t("selectLocation")}</Text></TouchableOpacity>)}{!stockLocations.length && <Text style={styles.error}>{t("noActiveStock")}</Text>}</View>}
      <Text style={styles.total}>{t("total")} TZS {total.toLocaleString("en-US")}</Text>
      <Text style={styles.meta}>{t("paymentMethod")}</Text><View style={styles.methods}>{methods.map((m) => <TouchableOpacity key={m} disabled={busy || !!pendingSale} onPress={() => setMethod(m)} style={[styles.chip, method === m && styles.chipActive]}><Text style={[styles.chipText, method === m && styles.chipTextActive]}>{m.replace(/_/g, " ")}</Text></TouchableOpacity>)}</View>
      <TextInput style={styles.input} editable={!busy && !pendingSale} keyboardType="decimal-pad" value={paymentAmount} onChangeText={setPaymentAmount} placeholder={t("amountFor") + " " + methodLabel(method) + " (TZS)"} />
      <TouchableOpacity style={styles.addPayment} onPress={addPaymentPart} disabled={busy || !!pendingSale || payment.balance <= 0}><Text style={styles.addPaymentText}>{t("addPaymentPart")}</Text></TouchableOpacity>
      {paymentParts.map((part, index) => <View key={index} style={styles.line}><Text style={styles.name}>{methodLabel(part.method)}</Text><Text style={styles.meta}>TZS {part.amount.toLocaleString("en-US")}</Text><TouchableOpacity disabled={busy || !!pendingSale} onPress={() => setPaymentParts((old) => old.filter((_, i) => i !== index))}><Text style={styles.removeText}>{t("remove")}</Text></TouchableOpacity></View>)}
      <Text style={styles.meta}>{t("paidAmount")} TZS {payment.paid.toLocaleString("en-US")} · {t("outstandingBalance")} TZS {payment.balance.toLocaleString("en-US")} · {t("changeAmount")} TZS {payment.change.toLocaleString("en-US")}</Text>
      <TouchableOpacity disabled={busy || !cart.length || !validDiscount || !!pendingSale || !!selectedCashier || (requiresStockLocation && !stockLocationId) || (saleType === "paid" && payment.balance > 0) || (saleType !== "paid" && (payment.balance <= 0 || payment.change > 0)) || payment.overNonCash > 0} onPress={submit} style={[styles.submit, (!cart.length || busy || !validDiscount || !!pendingSale || (requiresStockLocation && !stockLocationId) || (saleType === "paid" && payment.balance > 0) || (saleType !== "paid" && (payment.balance <= 0 || payment.change > 0)) || payment.overNonCash > 0) && styles.disabled]}><Text style={styles.submitText}>{busy ? t("processing") : saleType === "credit" ? t("recordCreditSale") : saleType === "cod" ? t("recordCodSale") : t("completeSale")}</Text></TouchableOpacity>
      {!!notice && <Text style={styles.notice}>{notice}</Text>}
    </View>
    </>}
  </ScrollView>{isTablet && screen === "products" ? <View style={styles.tabletCart}><Text style={styles.tabletCartTitle}>{t("cartHeading")}</Text>{cart.length ? cart.map((line) => <View key={line.productId} style={styles.tabletCartLine}><Text style={styles.tabletCartName} numberOfLines={1}>{line.name} × {line.quantity}</Text><Text style={styles.tabletCartPrice}>TZS {(line.unitPrice * line.quantity).toLocaleString("en-US")}</Text></View>) : <Text style={styles.tabletCartEmpty}>{t("cartEmpty")}</Text>}<View style={styles.tabletCartTotal}><Text style={styles.tabletCartTitle}>{t("total")}</Text><Text style={styles.tabletCartTitle}>TZS {subtotal.toLocaleString("en-US")}</Text></View><TouchableOpacity style={styles.submit} onPress={onNavigateToCart}><Text style={styles.submitText}>{t("checkout")}</Text></TouchableOpacity></View> : null}{!isTablet && screen === "products" && cart.length > 0 ? <TouchableOpacity accessibilityRole="button" style={styles.cartDock} onPress={onNavigateToCart}><View><Text style={styles.cartDockTitle}>{t("viewCart")} · {cart.reduce((sum, line) => sum + line.quantity, 0)} {t("items")}</Text><Text style={styles.cartDockMeta}>{t("total")} TZS {subtotal.toLocaleString("en-US")}</Text></View><Text style={styles.cartDockAction}>›</Text></TouchableOpacity> : null}
    <Modal visible={!!acceptedReceipt} transparent animationType="slide" onRequestClose={() => setAcceptedReceipt(null)}>
      <View style={styles.receiptBackdrop}><View style={styles.receiptSheet}>
        <Text style={styles.receiptTitle}>{t("saleReceiptReady")}</Text>
        <Text style={styles.receiptMeta}>{acceptedReceipt?.receiptNumber || String(acceptedReceipt?.id || t("recordedFallback"))}</Text>
        <Text style={styles.receiptMeta}>{businessName}</Text>
        <Text style={styles.receiptTotal}>TZS {Number(acceptedReceipt?.total || 0).toLocaleString("en-US")}</Text>
        <TouchableOpacity disabled={receiptBusy || !acceptedReceipt} style={styles.receiptPrimary} onPress={async () => { if (!acceptedReceipt) return; setReceiptBusy(true); try { await printPosReceipt(acceptedReceipt,businessName,language); } catch(e) { setNotice(e instanceof Error ? e.message : t("receiptLoadFailed")); } finally { setReceiptBusy(false); } }}><Text style={styles.receiptPrimaryText}>{t("printReceipt")}</Text></TouchableOpacity>
        <TouchableOpacity disabled={receiptBusy || !acceptedReceipt} style={styles.receiptSecondary} onPress={async () => { if (!acceptedReceipt) return; setReceiptBusy(true); try { await sharePosReceipt(acceptedReceipt,businessName,language); } catch(e) { setNotice(e instanceof Error ? e.message : t("receiptLoadFailed")); } finally { setReceiptBusy(false); } }}><Text style={styles.receiptSecondaryText}>{t("shareReceipt")}</Text></TouchableOpacity>
        <TouchableOpacity style={styles.receiptDone} onPress={() => setAcceptedReceipt(null)}><Text style={styles.receiptDoneText}>{t("receiptDone")}</Text></TouchableOpacity>
      </View></View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  receiptBackdrop:{flex:1,backgroundColor:"#10182899",justifyContent:"flex-end"},receiptSheet:{backgroundColor:"#fff",borderTopLeftRadius:24,borderTopRightRadius:24,padding:22,paddingBottom:32},receiptTitle:{fontSize:21,fontWeight:"900",color:"#101828"},receiptMeta:{fontSize:13,color:"#667085",marginTop:7},receiptTotal:{fontSize:29,fontWeight:"900",color:"#1769e0",marginVertical:18},receiptPrimary:{minHeight:48,backgroundColor:"#1769e0",borderRadius:11,alignItems:"center",justifyContent:"center"},receiptPrimaryText:{color:"#fff",fontSize:15,fontWeight:"800"},receiptSecondary:{minHeight:48,borderWidth:1,borderColor:"#d0d5dd",borderRadius:11,alignItems:"center",justifyContent:"center",marginTop:9},receiptSecondaryText:{color:"#182230",fontSize:15,fontWeight:"800"},receiptDone:{minHeight:44,alignItems:"center",justifyContent:"center",marginTop:7},receiptDoneText:{color:"#667085",fontWeight:"700"}, wrap: { flex: 1 }, tabletLayout: { flexDirection: "row" }, scroller: { flex: 1 }, tabletScroller: { flex: 1.7 }, tabletCart: { flex: 1, minWidth: 260, maxWidth: 390, backgroundColor: "#fff", borderLeftWidth: 1, borderColor: "#e6ebf2", padding: 16 }, tabletCartTitle: { color: "#101828", fontSize: 16, fontWeight: "900" }, tabletCartLine: { paddingVertical: 11, borderBottomWidth: 1, borderColor: "#eef1f5" }, tabletCartName: { color: "#344054", fontSize: 13, fontWeight: "700" }, tabletCartPrice: { color: "#1769e0", fontSize: 12, marginTop: 4, fontWeight: "800" }, tabletCartEmpty: { color: "#667085", fontSize: 13, marginTop: 18 }, tabletCartTotal: { borderTopWidth: 1, borderColor: "#e6ebf2", paddingTop: 14, marginTop: 14, flexDirection: "row", justifyContent: "space-between" }, content: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24 }, resultCount: { color: "#667085", fontSize: 12, fontWeight: "700", marginTop: 10 }, searchEmpty: { minHeight: 130, alignItems: "center", justifyContent: "center", padding: 20, marginTop: 12, backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: "#e6ebf2" }, searchEmptyTitle: { color: "#182230", fontSize: 16, fontWeight: "800", textAlign: "center" }, searchEmptyText: { color: "#667085", fontSize: 13, textAlign: "center", marginTop: 6 }, noResults: { padding: 20, alignItems: "center" }, noResultsTitle: { color: "#182230", fontSize: 15, fontWeight: "800" }, cartDock: { minHeight: 62, marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 16, borderRadius: 14, backgroundColor: "#1769e0", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, cartDockTitle: { color: "#fff", fontSize: 14, fontWeight: "900" }, cartDockMeta: { color: "#e7f0ff", fontSize: 12, marginTop: 3 }, cartDockAction: { color: "#fff", fontSize: 28, fontWeight: "700" }, heading: { color: "#111827", fontSize: 20, fontWeight: "800", marginBottom: 6 }, sub: { color: "#8290a3", fontSize: 13, marginBottom: 10 }, searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
productForm: { backgroundColor: "#fff", borderRadius: 22, borderWidth: 1, borderColor: "#e4eaf2", padding: 16, marginTop: 14, marginBottom: 18, shadowColor: "#101828", shadowOpacity: 0.07, shadowRadius: 16, shadowOffset: { width: 0, height: 5 }, elevation: 3 }, formHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: "#edf1f6" }, formHeaderCopy: { flex: 1, paddingRight: 12 }, formEyebrow: { color: "#1769e0", fontSize: 10, fontWeight: "900", letterSpacing: 1.4, marginBottom: 5 }, formTitle: { color: "#101828", fontSize: 23, fontWeight: "900" }, formIntro: { color: "#667085", fontSize: 13, lineHeight: 19, marginTop: 5 }, formClose: { width: 38, height: 38, borderRadius: 12, backgroundColor: "#f2f4f7", alignItems: "center", justifyContent: "center" }, formCloseText: { color: "#475467", fontSize: 26, lineHeight: 28 }, formSection: { paddingTop: 18, paddingBottom: 17, borderBottomWidth: 1, borderBottomColor: "#edf1f6" }, formSectionHead: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 }, formSectionNumber: { width: 30, height: 30, borderRadius: 10, overflow: "hidden", textAlign: "center", textAlignVertical: "center", color: "#1769e0", backgroundColor: "#edf4ff", fontSize: 12, fontWeight: "900", paddingTop: 7 }, formSectionCopy: { flex: 1 }, formSectionTitle: { color: "#1d2939", fontSize: 16, fontWeight: "900" }, formHelper: { color: "#667085", fontSize: 12, lineHeight: 17, marginTop: 3 }, fieldLabel: { color: "#344054", fontSize: 13, fontWeight: "800", marginTop: 12, marginBottom: 5 }, fieldInput: { minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: "#dce3ec", backgroundColor: "#fbfcfe", paddingHorizontal: 13, paddingVertical: 12, color: "#101828", fontSize: 15 }, descriptionInput: { minHeight: 86 }, formFieldRow: { flexDirection: "row", gap: 10, marginTop: 10 }, formFieldHalf: { flex: 1, minWidth: 0 }, photoDropArea: { borderWidth: 1, borderColor: "#dce3ec", borderStyle: "dashed", borderRadius: 16, padding: 12, backgroundColor: "#fbfcff" }, photoEmpty: { minHeight: 112, alignItems: "center", justifyContent: "center" }, photoEmptyIcon: { color: "#1769e0", fontSize: 30, marginBottom: 4 }, photoEmptyTitle: { color: "#344054", fontSize: 14, fontWeight: "800" }, photoPrimaryAction: { flex: 1, minHeight: 48, borderRadius: 11, backgroundColor: "#1769e0", alignItems: "center", justifyContent: "center", paddingHorizontal: 8 }, photoPrimaryText: { color: "#fff", fontSize: 13, fontWeight: "800", textAlign: "center" }, photoSecondaryAction: { flex: 1, minHeight: 48, borderRadius: 11, borderWidth: 1, borderColor: "#cbd5e1", backgroundColor: "#fff", alignItems: "center", justifyContent: "center", paddingHorizontal: 8 }, photoSecondaryText: { color: "#344054", fontSize: 13, fontWeight: "800", textAlign: "center" }, photoCount: { color: "#667085", fontSize: 12, fontWeight: "700", marginTop: 8, textAlign: "right" }, marketplaceToggleRow: { flexDirection: "row", alignItems: "center", gap: 12 }, toggleTrack: { width: 48, height: 28, borderRadius: 14, padding: 3, backgroundColor: "#d0d5dd", justifyContent: "center" }, toggleTrackActive: { backgroundColor: "#1769e0" }, toggleThumb: { width: 22, height: 22, borderRadius: 11, backgroundColor: "#fff" }, toggleThumbActive: { alignSelf: "flex-end" }, categorySuggestion: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: "#edf4ff" }, categorySuggestionLabel: { color: "#475467", fontSize: 11, fontWeight: "700" }, categorySuggestionValue: { color: "#175cd3", fontSize: 14, fontWeight: "800", marginTop: 3 }, marketplaceExpanded: { marginTop: 14, padding: 13, borderRadius: 14, borderWidth: 1, borderColor: "#d7e5fb", backgroundColor: "#f7faff", gap: 8 }, marketplaceExpandedTitle: { color: "#1d2939", fontSize: 14, fontWeight: "900" }, marketplaceStatus: { color: "#475467", fontSize: 13, lineHeight: 19, marginTop: 5 }, retryCategoryButton: { alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9, backgroundColor: "#eaf2ff", marginTop: 8 }, retryCategoryText: { color: "#175cd3", fontSize: 13, fontWeight: "800" }, formSaveButton: { minHeight: 54, borderRadius: 14, backgroundColor: "#1769e0", alignItems: "center", justifyContent: "center", marginTop: 18 }, formSaveText: { color: "#fff", fontSize: 16, fontWeight: "900" }, formFooterNote: { color: "#98a2b3", fontSize: 11, textAlign: "center", marginTop: 9 }, formDivider: { height: 1, backgroundColor: "#eef1f5", marginTop: 16, marginBottom: 8 }, catalogueActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }, sectionLabel: { color: "#344054", fontSize: 14, fontWeight: "800" }, addProductButton: { backgroundColor: "#eaf2ff", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 }, addProductButtonText: { color: "#1769e0", fontSize: 12, fontWeight: "900" },
searchInput: { flex: 1, marginBottom: 0 },
scanButton: { width: 50, height: 48, borderRadius: 12, backgroundColor: "#1769e0", alignItems: "center", justifyContent: "center", marginTop: 10 },
scanButtonText: { fontSize: 25, color: "#fff", fontWeight: "800" },
photoActions: { flexDirection: "row", gap: 8, alignItems: "center" },
galleryButton: { flex: 1, minHeight: 48, borderRadius: 12, backgroundColor: "#eaf2ff", alignItems: "center", justifyContent: "center", marginTop: 10, paddingHorizontal: 10 },
galleryButtonText: { color: "#1769e0", fontSize: 14, fontWeight: "800" },
scannerPanel: { marginTop: 12, backgroundColor: "#101828", borderRadius: 16, padding: 10, overflow: "hidden" },
cameraPreview: { width: "100%", height: 230, borderRadius: 12, overflow: "hidden" },
scannerActions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingTop: 10 },
scannerHint: { flex: 1, minWidth: "100%", color: "#fff", fontSize: 12, fontWeight: "700" },
scannerAction: { backgroundColor: "#344054", borderRadius: 9, paddingHorizontal: 12, paddingVertical: 9 },
scannerActionText: { color: "#fff", fontSize: 12, fontWeight: "700" },
scannerClose: { backgroundColor: "#1769e0", borderRadius: 9, paddingHorizontal: 14, paddingVertical: 9 },
scannerCloseText: { color: "#fff", fontSize: 12, fontWeight: "800" },
categoryRow: { gap: 8, paddingVertical: 12 },
categoryChip: { borderWidth: 1, borderColor: "#dce3ec", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: "#fff" },
categoryChipActive: { backgroundColor: "#1769e0", borderColor: "#1769e0" },
categoryText: { color: "#526174", fontSize: 12, fontWeight: "700" },
categoryTextActive: { color: "#fff" },
productGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10, marginTop: 4 },
product: { minHeight: 190, backgroundColor: "#fff", borderWidth: 1, borderColor: "#e6ebf2", borderRadius: 16, padding: 10, marginBottom: 2 },
productPhotoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }, productPhotoTile: { width: "31%", position: "relative" }, productPhotoPreview: { width: "100%", height: 92, borderRadius: 10 }, removeProductPhoto: { position: "absolute", top: 3, right: 3, width: 26, height: 26, borderRadius: 13, backgroundColor: "#111827", alignItems: "center", justifyContent: "center" }, removeProductPhotoText: { color: "#fff", fontSize: 20, lineHeight: 22 },
productImage: { width: "100%", height: 92, borderRadius: 11, backgroundColor: "#f2f4f7", marginBottom: 9 },
productImageFallback: { width: "100%", height: 92, borderRadius: 11, backgroundColor: "#edf4ff", alignItems: "center", justifyContent: "center", marginBottom: 9 },
productImageFallbackText: { fontSize: 30, fontWeight: "900", color: "#1769e0" },
productFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 9 },
addIcon: { width: 28, height: 28, borderRadius: 9, backgroundColor: "#1769e0", alignItems: "center", justifyContent: "center" },
addIconText: { color: "#fff", fontSize: 20, lineHeight: 22, fontWeight: "700" }, flex: { flex: 1 }, name: { color: "#111827", fontSize: 14, fontWeight: "600" }, meta: { color: "#8290a3", fontSize: 12, marginTop: 4 }, price: { color: "#1769e0", fontSize: 13, fontWeight: "800" }, panel: { backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#dce3ec", padding: 14, marginTop: 16 }, line: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, borderBottomWidth: 1, borderColor: "#eef1f5" }, quantity: { flexDirection: "row", alignItems: "center", gap: 8 }, qtyButton: { width: 32, height: 32, borderRadius: 8, backgroundColor: "#edf3fb", alignItems: "center", justifyContent: "center" }, qtyText: { color: "#1769e0", fontSize: 20, fontWeight: "700" }, qtyValue: { minWidth: 18, textAlign: "center", color: "#111827", fontWeight: "700" }, input: { backgroundColor: "#f8faff", borderRadius: 12, borderWidth: 1, borderColor: "#e6ebf2", paddingHorizontal: 14, paddingVertical: 13, minHeight: 50, color: "#111827", marginTop: 10, fontSize: 15 }, error: { color: "#b42318", fontSize: 12, marginTop: 5 }, total: { color: "#111827", fontSize: 20, fontWeight: "900", marginTop: 14 }, methods: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginVertical: 8 }, chip: { borderWidth: 1, borderColor: "#dce3ec", borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7 }, chipActive: { backgroundColor: "#1769e0", borderColor: "#1769e0" }, chipText: { color: "#526174", fontSize: 12, textTransform: "capitalize" }, chipTextActive: { color: "#fff" }, submit: { backgroundColor: "#1769e0", minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 10, marginTop: 14 }, submitText: { color: "#fff", fontSize: 15, fontWeight: "800" }, retry: { backgroundColor: "#fff7e8", borderRadius: 9, padding: 12, marginTop: 12, alignItems: "center" }, retryText: { color: "#9a5b00", fontWeight: "700" }, addPayment: { backgroundColor: "#edf3fb", borderRadius: 8, padding: 10, alignItems: "center", marginTop: 8 }, addPaymentText: { color: "#1769e0", fontWeight: "700" }, removeText: { color: "#b42318", fontSize: 12, fontWeight: "700" }, disabled: { opacity: 0.45 }, notice: { color: "#526174", fontSize: 13, marginTop: 10 }, failedSale: { borderTopWidth: 1, borderColor: "#eef1f5", paddingTop: 10, marginTop: 10, gap: 4 } });
