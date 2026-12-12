import { unitPrice } from '../public/utils/salePrice';
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getAccessToken } from '../api/tokenStore';

const CartContext = createContext(null);

// ── Resolve a per-user storage key so each account has its own cart ─────────
// Falls back to a shared "guest" cart when no one is logged in.
const getUserKey = () => {
  try {
    const token = getAccessToken();
    if (!token) return 'guest';
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload?.sub ? `user_${payload.sub}` : 'guest';
  } catch {
    return 'guest';
  }
};

const cartStorageKey = (userKey) => `kentexa_cart_${userKey}`;

const loadCart = (userKey) => {
  try {
    const saved = localStorage.getItem(cartStorageKey(userKey));
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
};

/**
 * Owner 2026-11-10: "when a user has no account, when he starts creating an account the product is
 * lost". What a person put in the cart before signing in (or signing up) moves into their account's
 * cart: a guest line replaces the same product's line (it is the newest choice, and keeps a
 * reseller's offer); then the guest cart is emptied.
 */
export const mergeGuestCart = (guest, mine) => {
  const out = Array.isArray(mine) ? [...mine] : [];
  for (const g of Array.isArray(guest) ? guest : []) {
    const i = out.findIndex((x) => x.id === g.id);
    if (i >= 0) out[i] = g; else out.push(g);
  }
  return out;
};

/** A signed-in person's cart, with anything left in the guest cart moved in (then cleared). */
const cartFor = (userKey) => {
  if (userKey === 'guest') return loadCart('guest');
  const guest = loadCart('guest');
  if (!guest.length) return loadCart(userKey);
  const merged = mergeGuestCart(guest, loadCart(userKey));
  try {
    localStorage.setItem(cartStorageKey(userKey), JSON.stringify(merged));
    localStorage.removeItem(cartStorageKey('guest'));
  } catch { /* storage blocked */ }
  return merged;
};

export const CartProvider = ({ children }) => {
  const [userKey, setUserKey] = useState(getUserKey);
  const [cart, setCart] = useState(() => cartFor(getUserKey()));

  // Persist cart under the current user's key whenever it changes
  useEffect(() => {
    localStorage.setItem(cartStorageKey(userKey), JSON.stringify(cart));
  }, [cart, userKey]);

  // ── Detect login/logout (token change) and switch to that user's cart ──────
  // Covers: cross-tab login via the native 'storage' event, and same-tab
  // login/logout via a custom 'kentexa-auth-changed' event (dispatch this
  // from handleLoginSuccess / handleLogout in App.js).
  const refreshUserKey = useCallback(() => {
    const newKey = getUserKey();
    setUserKey(prevKey => {
      if (newKey !== prevKey) setCart(cartFor(newKey));
      return newKey;
    });
  }, []);

  useEffect(() => {
    window.addEventListener('storage', refreshUserKey);
    window.addEventListener('kentexa-auth-changed', refreshUserKey);
    return () => {
      window.removeEventListener('storage', refreshUserKey);
      window.removeEventListener('kentexa-auth-changed', refreshUserKey);
    };
  }, [refreshUserKey]);

  // A sold-out product (stock 0) is never added; returns false so the caller can say so.
  const addToCart = (product, quantity = 1) => {
    if (product.productType !== 'digital' && Number(product.stock) <= 0) return false;
    setCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      // "Uza tena": one line per product. Bought through a different reseller's link (or the shop
      // itself), the line takes the new price and offer instead of adding to the old one.
      if (existing && (existing.resaleOfferId || null) !== (product.resaleOfferId || null)) {
        return prev.map(item => (item.id === product.id
          ? { ...product, quantity: product.productType === 'digital' ? quantity : Math.min(quantity, Number(product.stock)) }
          : item));
      }
      if (existing) {
        return prev.map(item =>
          item.id === product.id
            ? { ...item, quantity: Math.min(item.quantity + quantity, item.stock) }
            : item
        );
      }
      return [...prev, { ...product, quantity: product.productType === 'digital' ? quantity : Math.min(quantity, Number(product.stock)) }];
    });
    return true;
  };

  // The server's current stock for a cart item: lowers the quantity when fewer are left.
  const syncStock = (productId, stock) => {
    setCart(prev => prev.map(item =>
      item.id === productId ? { ...item, stock, quantity: Math.min(item.quantity, stock) } : item
    ));
  };

  const removeFromCart = (productId) => {
    setCart(prev => prev.filter(item => item.id !== productId));
  };

  const updateQuantity = (productId, quantity) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart(prev =>
      prev.map(item =>
        item.id === productId
          ? { ...item, quantity: Math.min(quantity, item.stock) }
          : item
      )
    );
  };

  const clearCart = () => setCart([]);
  const isInCart = (productId) => cart.some(item => item.id === productId);
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const cartTotal = cart.reduce(
    (sum, item) => sum + unitPrice(item) * item.quantity, 0
  );

  return (
    <CartContext.Provider value={{
      cart,
      addToCart,
      removeFromCart,
      updateQuantity,
      syncStock,
      clearCart,
      cartCount,
      cartTotal,
      isInCart,
    }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => useContext(CartContext);
