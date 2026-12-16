import React, { useEffect, useMemo, useState } from "react";
import Navbar from "./components/Navbar";
import HomePage from "./page/HomePage";
import CheckoutPage from "./page/CheckoutPage";
import AdminPage from "./page/AdminPage";
import AuthModal from "./components/AuthModal";

const USER_STORAGE_KEY = "shoping_user";

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [cartItems, setCartItems] = useState([]);
  const [page, setPage] = useState("home"); // "home" | "checkout" | "admin"
  const [apiOnline, setApiOnline] = useState(null);

  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem(USER_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState("");
  const [pendingAction, setPendingAction] = useState(null); // { type: "add", product } | { type: "checkout" }

  useEffect(() => {
    const apiBase = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
    fetch(`${apiBase}/api/health`)
      .then((res) => res.json())
      .then((data) => setApiOnline(Boolean(data?.ok)))
      .catch(() => setApiOnline(false));
  }, []);

  const addProductToCart = (product) => {
    if (!product) return;
    setCartItems((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.id === product.id
            ? { ...item, qty: Number(item.qty || 1) + 1 }
            : item
        );
      }
      return [...prev, { ...product, qty: 1 }];
    });
  };

  const handleAuthSuccess = (loggedInUser) => {
    setUser(loggedInUser);
    try {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(loggedInUser));
    } catch {
      // ignore storage error
    }
    setAuthNotice("");

    if (pendingAction?.type === "add" && pendingAction.product) {
      addProductToCart(pendingAction.product);
    } else if (pendingAction?.type === "checkout") {
      setPage("checkout");
    }
    setPendingAction(null);
  };

  const handleLogout = () => {
    setUser(null);
    setPendingAction(null);
    setPage("home");
    try {
      localStorage.removeItem(USER_STORAGE_KEY);
    } catch {
      // ignore storage error
    }
  };

  const handleAddToCart = (product) => {
    if (!user) {
      setPendingAction({ type: "add", product });
      setAuthNotice("กรุณาเข้าสู่ระบบก่อนกดใส่ตะกร้าหรือสั่งซื้อสินค้า");
      setAuthModalOpen(true);
      return;
    }
    addProductToCart(product);
  };

  const handleOpenCart = () => {
    if (!user) {
      setPendingAction({ type: "checkout" });
      setAuthNotice("กรุณาเข้าสู่ระบบก่อนเข้าหน้าตะกร้าและชำระเงิน");
      setAuthModalOpen(true);
      return;
    }
    setPage("checkout");
  };

  const handleUpdateQty = (productId, nextQty) => {
    if (nextQty <= 0) {
      setCartItems((prev) => prev.filter((item) => item.id !== productId));
      return;
    }
    setCartItems((prev) =>
      prev.map((item) =>
        item.id === productId ? { ...item, qty: nextQty } : item
      )
    );
  };

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + Number(item.qty || 1), 0),
    [cartItems]
  );

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-hidden transition-colors duration-300 ${
        darkMode ? "bg-slate-950 text-slate-100" : "bg-slate-50 text-slate-800"
      }`}
    >
      <Navbar
        cartCount={cartCount}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        apiOnline={apiOnline}
        user={user}
        onOpenAuth={() => {
          setAuthNotice("");
          setAuthModalOpen(true);
        }}
        onLogout={handleLogout}
        onOpenCart={handleOpenCart}
        onOpenAdmin={() => setPage("admin")}
        onOpenHome={() => setPage("home")}
      />

      {page === "admin" ? (
        <AdminPage
          user={user}
          darkMode={darkMode}
          onBackToShop={() => setPage("home")}
        />
      ) : page === "checkout" ? (
        <CheckoutPage
          user={user}
          cartItems={cartItems}
          darkMode={darkMode}
          onBackToShop={() => setPage("home")}
          onUpdateQty={handleUpdateQty}
          onClearCart={() => setCartItems([])}
        />
      ) : (
        <HomePage
          searchQuery={searchQuery}
          darkMode={darkMode}
          user={user}
          onAddToCart={handleAddToCart}
        />
      )}

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingAction(null);
        }}
        onSuccess={handleAuthSuccess}
        darkMode={darkMode}
        notice={authNotice}
      />
    </div>
  );
}