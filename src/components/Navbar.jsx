import React from "react";

export default function Navbar({
  cartCount = 0,
  searchQuery = "",
  onSearchChange,
  darkMode = false,
  onToggleDarkMode,
  apiOnline = null,
  user = null,
  onOpenAuth,
  onLogout,
  onOpenCart,
  onOpenAdmin,
  onOpenHome,
}) {
  const handleBrandClick = (e) => {
    if (onOpenHome) {
      e.preventDefault();
      onOpenHome();
    }
  };

  return (
    <header
      className={`sticky top-0 z-40 w-full border-b backdrop-blur-md transition-colors ${
        darkMode
          ? "border-slate-800/80 bg-slate-950/85 text-slate-100"
          : "border-slate-200/80 bg-white/85 text-slate-800"
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3 sm:px-6">
        {/* โลโก้ + สถานะ API */}
        <a
          href="#home"
          onClick={handleBrandClick}
          className="flex shrink-0 items-center gap-2"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-sm font-extrabold text-white shadow-sm">
            S
          </span>
          <div className="hidden sm:block">
            <div className="flex items-center gap-1.5 text-sm font-extrabold leading-none">
              <span>SHOPING</span>
              <span
                title={
                  apiOnline === null
                    ? "กำลังเช็ก API..."
                    : apiOnline
                    ? "API ออนไลน์"
                    : "API ออฟไลน์"
                }
                className={`inline-block h-2 w-2 rounded-full ${
                  apiOnline === null
                    ? "bg-amber-400"
                    : apiOnline
                    ? "bg-emerald-500"
                    : "bg-rose-500"
                }`}
              />
            </div>
            <p className="mt-0.5 text-[10px] text-slate-400">
              {user ? `สวัสดี, ${user.name}` : "โหมดผู้เยี่ยมชม"}
            </p>
          </div>
        </a>

        {/* ช่องค้นหา */}
        <div className="min-w-0 max-w-md flex-1">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange?.(e.target.value)}
            placeholder="ค้นหาสินค้า..."
            className={`w-full rounded-xl border px-3 py-1.5 text-xs sm:text-sm focus:outline-none ${
              darkMode
                ? "border-slate-800 bg-slate-900 text-slate-100 placeholder:text-slate-500"
                : "border-slate-200 bg-slate-100/80 text-slate-800 placeholder:text-slate-400"
            }`}
          />
        </div>

        {/* ปุ่มธีม + แอดมิน + บัญชีผู้ใช้ + ตะกร้า */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onToggleDarkMode}
            className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
              darkMode
                ? "bg-slate-800 text-amber-300 hover:bg-slate-700"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
            title="สลับโหมดมืด/สว่าง"
          >
            {darkMode ? "☀" : "🌙"}
          </button>

          {user?.role === "admin" && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="rounded-xl bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 shadow-sm transition hover:bg-amber-400 active:scale-95 sm:px-3"
            >
              แอดมิน
            </button>
          )}

          {user ? (
            <button
              type="button"
              onClick={onLogout}
              className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                darkMode
                  ? "bg-slate-800 text-rose-400 hover:bg-slate-700"
                  : "bg-rose-50 text-rose-600 hover:bg-rose-100"
              }`}
            >
              ออก
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className={`rounded-xl px-2.5 py-1.5 text-xs font-bold transition sm:px-3 ${
                darkMode
                  ? "bg-slate-800 text-slate-200 hover:bg-slate-700"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              เข้าสู่ระบบ
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCart}
            className="rounded-xl bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-500 active:scale-95 sm:px-3"
          >
            ตะกร้า ({cartCount})
          </button>
        </div>
      </div>
    </header>
  );
}