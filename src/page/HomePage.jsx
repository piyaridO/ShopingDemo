import React, { useEffect, useMemo, useState } from "react";

const GRADIENTS = [
  "from-indigo-500 to-purple-600",
  "from-sky-500 to-cyan-500",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
];

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

export default function HomePage({
  searchQuery = "",
  darkMode = false,
  user = null,
  onAddToCart,
}) {
  const [products, setProducts] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState("ทั้งหมด");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchProducts = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/products`);
      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ไม่สามารถดึงข้อมูลสินค้าจาก Aiven ได้");
      }

      setProducts(data.products || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const categories = useMemo(() => {
    const unique = Array.from(
      new Set(products.map((p) => p.category).filter(Boolean))
    );
    return ["ทั้งหมด", ...unique];
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((item) => {
      const matchCategory =
        selectedCategory === "ทั้งหมด" || item.category === selectedCategory;
      const matchSearch = (item.name || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase().trim());
      return matchCategory && matchSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  return (
    <main
      id="home"
      className="mx-auto w-full max-w-6xl px-3 py-5 sm:px-6 sm:py-8"
    >
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 p-6 text-white shadow-xl shadow-indigo-500/20 sm:p-10">
        <div className="relative z-10 max-w-xl">
          <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-sm">
            คอลเลกชันใหม่ 2026 • ส่งไวทั่วไทย
          </span>
          <h1 className="mt-3 text-2xl leading-tight font-extrabold tracking-tight sm:text-4xl">
            ช้อปสินค้าคัดคุณภาพ ครบจบในที่เดียว
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-indigo-100 sm:text-base">
            เข้าชมสินค้าได้ทันทีตลอดเวลา{" "}
            {user
              ? `เข้าสู่ระบบแล้วในชื่อ ${user.name} พร้อมกดใส่ตะกร้าได้ทันที`
              : "หากต้องการกดใส่ตะกร้าหรือสั่งซื้อ ระบบจะให้เข้าสู่ระบบก่อน"}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a
              href="#featured"
              className="rounded-full bg-white px-5 py-2.5 text-xs font-bold text-indigo-600 shadow-sm transition hover:bg-indigo-50 sm:text-sm"
            >
              เลือกซื้อสินค้าเลย
            </a>
            <button
              type="button"
              onClick={fetchProducts}
              className="rounded-full border border-white/30 bg-white/10 px-5 py-2.5 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-white/20 sm:text-sm"
            >
              รีเฟรชข้อมูล
            </button>
          </div>
        </div>

        <div className="pointer-events-none absolute -top-12 -right-12 h-48 w-48 rounded-full bg-white/10 blur-2xl sm:h-72 sm:w-72" />
        <div className="pointer-events-none absolute -bottom-16 right-16 h-40 w-40 rounded-full bg-indigo-400/20 blur-xl" />
      </section>

      {/* หมวดหมู่ */}
      <section id="categories" className="mt-6 sm:mt-8">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold sm:text-lg">หมวดหมู่สินค้า</h2>
          <span className="text-xs text-slate-400">
            แสดง {filteredProducts.length} รายการ
          </span>
        </div>

        <div className="mt-3 flex w-full gap-2 overflow-x-auto pb-2">
          {categories.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/25"
                    : darkMode
                    ? "bg-slate-900 text-slate-300 hover:bg-slate-800"
                    : "bg-white text-slate-600 shadow-xs hover:bg-slate-100"
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>
      </section>

      {/* รายการสินค้าจาก Aiven */}
      <section id="featured" className="mt-5 sm:mt-6">
        {loading && (
          <div
            className={`rounded-2xl p-8 text-center text-sm ${
              darkMode ? "bg-slate-900 text-slate-400" : "bg-white text-slate-500"
            }`}
          >
            กำลังโหลดข้อมูลสินค้าจาก Aiven...
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-500">
            <p className="font-semibold">โหลดข้อมูลไม่สำเร็จ: {error}</p>
            <p className="mt-1 text-xs opacity-80">
              ตรวจสอบว่า Worker (`worker/index.js`) และ endpoint `/api/products` ทำงานปกติแล้วหรือยัง
            </p>
          </div>
        )}

        {!loading && !error && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {filteredProducts.map((product, index) => (
              <article
                key={product.id}
                className={`group flex flex-col justify-between overflow-hidden rounded-2xl p-3.5 transition-all duration-200 hover:-translate-y-0.5 ${
                  darkMode
                    ? "bg-slate-900/90 shadow-lg shadow-black/20"
                    : "bg-white shadow-sm hover:shadow-md"
                }`}
              >
                <div>
                  <div
                    className={`relative flex h-40 w-full items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br ${
                      GRADIENTS[index % GRADIENTS.length]
                    } text-white`}
                  >
                    {product.image_url ? (
                      <img
                        src={product.image_url}
                        alt={product.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-3xl font-bold opacity-85">
                        {(product.name || "S").slice(0, 1)}
                      </span>
                    )}

                    {product.tag && (
                      <span className="absolute top-2.5 left-2.5 rounded-full bg-black/25 px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-xs">
                        {product.tag}
                      </span>
                    )}
                  </div>

                  <p className="mt-3 text-[11px] font-medium text-indigo-500">
                    {product.category || "ทั่วไป"}
                  </p>
                  <h3 className="mt-0.5 line-clamp-2 text-sm font-bold sm:text-base">
                    {product.name}
                  </h3>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 pt-2">
                  <span
                    className={`text-base font-extrabold ${
                      darkMode ? "text-indigo-400" : "text-indigo-600"
                    }`}
                  >
                    ฿{Number(product.price || 0).toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={() => onAddToCart?.(product)}
                    className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 active:scale-95"
                  >
                    {user ? "+ ใส่ตะกร้า" : "ล็อกอินเพื่อสั่ง"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        {!loading && !error && filteredProducts.length === 0 && (
          <div
            className={`mt-4 rounded-2xl p-8 text-center text-sm ${
              darkMode ? "bg-slate-900 text-slate-400" : "bg-white text-slate-500"
            }`}
          >
            ไม่พบสินค้าที่ตรงกับคำค้นหา "{searchQuery}"
          </div>
        )}
      </section>
    </main>
  );
}