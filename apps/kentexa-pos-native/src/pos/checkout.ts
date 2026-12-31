import type { PosProduct } from "./catalogue";

export type CartLine = {
  productId: number;
  name: string;
  quantity: number;
  unitPrice: number;
  stock: number;
};

export type PaymentPart = { method: "cash" | "mpesa" | "airtel_money" | "tigo_pesa" | "halopesa" | "bank"; amount: number };

export type CheckoutInput = {
  clientSaleId: string;
  cart: CartLine[];
  discountAmount?: number;
  payments: PaymentPart[];
  credit?: boolean;
  cod?: boolean;
  toShip?: boolean;
  customerName?: string;
  customerPhone?: string;
  stockLocationId?: number | null;
  requiresStockLocation?: boolean;
  cashierUserId?: number | null;
  cashierPinProof?: string | null;
};

export function calculatePayment(total: number, parts: PaymentPart[]) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const paid = parts.reduce((sum, part) => sum + Math.max(0, Number(part.amount) || 0), 0);
  const cash = parts.filter((part) => part.method === "cash").reduce((sum, part) => sum + Math.max(0, Number(part.amount) || 0), 0);
  const nonCash = paid - cash;
  return { paid, cash, balance: Math.max(0, safeTotal - paid), change: Math.max(0, paid - safeTotal), overNonCash: Math.max(0, nonCash - Math.max(0, safeTotal - cash)) };
}

export function validateCart(cart: CartLine[]): string | null {
  if (!cart.length) return "POS_CART_EMPTY";
  for (const line of cart) {
    if (!Number.isSafeInteger(line.productId) || line.productId <= 0 ||
        !Number.isSafeInteger(line.quantity) || line.quantity <= 0 ||
        !Number.isSafeInteger(line.unitPrice) || line.unitPrice < 0) return "POS_INVALID_CART_LINE";
    if (line.quantity > line.stock) return "POS_INSUFFICIENT_STOCK";
  }
  return null;
}

export function buildSalePayload(input: CheckoutInput): Record<string, unknown> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.clientSaleId)) throw new Error("POS_INVALID_CLIENT_SALE_ID");
  const error = validateCart(input.cart);
  if (error) throw new Error(error);
  const validMethods: PaymentPart["method"][] = ["cash", "mpesa", "airtel_money", "tigo_pesa", "halopesa", "bank"];
  if (!Array.isArray(input.payments) || input.payments.some((part) =>
    !part || !validMethods.includes(part.method) || !Number.isSafeInteger(part.amount) || part.amount <= 0
  )) throw new Error("POS_INVALID_PAYMENT_PART");
  const subtotal = input.cart.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal < 0) throw new Error("POS_TOTAL_OUT_OF_RANGE");
  const paymentTotal = input.payments.reduce((sum, part) => sum + part.amount, 0);
  if (!Number.isSafeInteger(paymentTotal)) throw new Error("POS_PAYMENT_TOTAL_OUT_OF_RANGE");
  const discountAmount = Number(input.discountAmount ?? 0);
  if (!Number.isSafeInteger(discountAmount) || discountAmount < 0) throw new Error("POS_INVALID_DISCOUNT_AMOUNT");
  if (discountAmount > subtotal) throw new Error("POS_DISCOUNT_EXCEEDS_SUBTOTAL");
  const total = subtotal - discountAmount;
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("POS_TOTAL_OUT_OF_RANGE");
  const totals = calculatePayment(total, input.payments);
  if (![totals.paid, totals.cash, totals.balance, totals.change, totals.overNonCash].every(Number.isSafeInteger)) {
    throw new Error("POS_PAYMENT_TOTAL_OUT_OF_RANGE");
  }
  if (totals.overNonCash > 0) throw new Error("POS_NON_CASH_OVERPAYMENT");
  if (!input.credit && !input.cod && totals.balance > 0) throw new Error("POS_PAYMENT_INCOMPLETE");
  if (input.requiresStockLocation && !(Number(input.stockLocationId) > 0)) throw new Error("POS_STOCK_LOCATION_REQUIRED");
  if (input.cashierUserId && !/^[a-f0-9]{64}$/i.test(input.cashierPinProof || "")) throw new Error("POS_CASHIER_PROOF_REQUIRED");

  const payments = totals.change > 0
    ? input.payments.map((part) => part.method === "cash" ? { ...part, amount: part.amount - totals.change } : part).filter((part) => part.amount > 0)
    : input.payments;
  return {
    channel: "local_pos",
    clientSaleId: input.clientSaleId,
    items: input.cart.map((line) => ({ productId: line.productId, quantity: line.quantity, unitPrice: line.unitPrice, lineDiscount: 0 })),
    discountAmount,
    paymentMethod: payments[0]?.method || "cash",
    amountPaid: Math.min(totals.paid, total),
    ...(payments.length ? { payments } : {}),
    ...(input.credit ? { credit: true } : {}),
    ...(input.cod ? { isCod: true } : {}),
    ...(input.toShip && !input.cod ? { toShip: true } : {}),
    ...(input.customerName?.trim() ? { customerName: input.customerName.trim() } : {}),
    ...(input.customerPhone?.trim() ? { customerPhone: input.customerPhone.trim() } : {}),
    ...(input.requiresStockLocation ? { stockLocationId: Number(input.stockLocationId) } : {}),
    ...(input.cashierUserId ? { cashierUserId: input.cashierUserId, cashierPinProof: input.cashierPinProof } : {}),
  };
}

export function addCartLine(product: PosProduct, quantity: number, cart: CartLine[]): CartLine[] {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new Error("POS_INVALID_QUANTITY");
  const current = cart.find((line) => line.productId === product.id)?.quantity || 0;
  if (current + quantity > product.stock) throw new Error("POS_INSUFFICIENT_STOCK");
  const next = cart.filter((line) => line.productId !== product.id);
  next.push({ productId: product.id, name: product.name, quantity: current + quantity, unitPrice: product.price, stock: product.stock });
  return next;
}
