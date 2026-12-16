import React, { useState } from "react";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

export default function AuthModal({
  isOpen,
  onClose,
  onSuccess,
  darkMode = false,
  notice = "",
}) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const endpoint =
        mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login" ? { email, password } : { name, email, password };

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ดำเนินการไม่สำเร็จ");
      }

      setPassword("");
      onSuccess?.(data.user);
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div
        className={`w-full max-w-md rounded-3xl p-6 shadow-2xl transition ${
          darkMode ? "bg-slate-900 text-slate-100" : "bg-white text-slate-800"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold">
              {mode === "login" ? "เข้าสู่ระบบผู้ใช้งาน" : "สมัครบัญชีผู้ใช้งาน"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {notice || "เข้าสู่ระบบก่อนกดใส่ตะกร้าหรือสั่งซื้อสินค้า"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl px-2.5 py-1 text-xs font-semibold ${
              darkMode
                ? "bg-slate-800 text-slate-300 hover:bg-slate-700"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            ปิด
          </button>
        </div>

        <div
          className={`mt-4 grid grid-cols-2 rounded-xl p-1 text-xs font-bold ${
            darkMode ? "bg-slate-800" : "bg-slate-100"
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`rounded-lg py-2 transition ${
              mode === "login"
                ? "bg-indigo-600 text-white"
                : "text-slate-500 hover:text-indigo-500"
            }`}
          >
            เข้าสู่ระบบ
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError("");
            }}
            className={`rounded-lg py-2 transition ${
              mode === "register"
                ? "bg-indigo-600 text-white"
                : "text-slate-500 hover:text-indigo-500"
            }`}
          >
            สมัครสมาชิก
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === "register" && (
            <div>
              <label className="block text-xs font-medium text-slate-400">
                ชื่อผู้ใช้งาน
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="เช่น สมชาย ใจดี"
                className={`mt-1 w-full rounded-xl border px-3.5 py-2 text-sm focus:outline-none ${
                  darkMode
                    ? "border-slate-700 bg-slate-800 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-800"
                }`}
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-400">
              อีเมล
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className={`mt-1 w-full rounded-xl border px-3.5 py-2 text-sm focus:outline-none ${
                darkMode
                  ? "border-slate-700 bg-slate-800 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-800"
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400">
              รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className={`mt-1 w-full rounded-xl border px-3.5 py-2 text-sm focus:outline-none ${
                darkMode
                  ? "border-slate-700 bg-slate-800 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-800"
              }`}
            />
          </div>

          {error && (
            <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-500">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading
              ? "กำลังดำเนินการ..."
              : mode === "login"
              ? "เข้าสู่ระบบ"
              : "สมัครสมาชิก"}
          </button>
        </form>
      </div>
    </div>
  );
}