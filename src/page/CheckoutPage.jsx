import { useEffect, useMemo, useRef, useState } from "react";

const PHONE_STORAGE_KEY = "shoping_last_phone";

const STATUS_LABELS = {
  paid_or_submitted: {
    text: "รอแอดมินตรวจสอบสลิป",
    badge: "bg-amber-100 text-amber-800 border-amber-200",
  },
  verified: {
    text: "อนุมัติยอดเงินแล้ว",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  shipping: {
    text: "กำลังจัดส่งสินค้า",
    badge: "bg-sky-100 text-sky-800 border-sky-200",
  },
  completed: {
    text: "ได้รับสินค้าเรียบร้อย",
    badge: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
  cancelled: {
    text: "ยกเลิกคำสั่งซื้อ",
    badge: "bg-rose-100 text-rose-800 border-rose-200",
  },
};

function compressImageFile(file, { maxWidth = 1280, quality = 0.78 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      resolve(file);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ไม่สามารถอ่านไฟล์รูปภาพได้"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("ไม่สามารถโหลดรูปภาพเพื่อบีบอัดได้"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const baseName = (file.name || "slip").replace(/\.[^.]+$/, "");
            const compressedFile = new File([blob], `${baseName}-compressed.jpg`, {
              type: "image/jpeg",
              lastModified: Date.now(),
            });
            resolve(
              compressedFile.size < file.size ? compressedFile : file
            );
          },
          "image/jpeg",
          quality
        );
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export default function CheckoutPage({
  cartItems = [],
  user = null,
  currentUser = null,
  darkMode = false,
  onUpdateQty,
  onClearCart,
  onBackToShop,
  onBack,
  onOrderSuccess,
}) {
  const activeUser = user || currentUser;

  const [customerName, setCustomerName] = useState(activeUser?.name || "");
  const [phone, setPhone] = useState(() => {
    try {
      return localStorage.getItem(PHONE_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });
  const [address, setAddress] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("promptpay");

  const [slipFile, setSlipFile] = useState(null);
  const [slipMeta, setSlipMeta] = useState(null);
  const [slipPreview, setSlipPreview] = useState("");
  const previewUrlRef = useRef("");
  const [compressing, setCompressing] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [myOrders, setMyOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const apiBase = useMemo(
    () => (import.meta.env.VITE_API_URL || "").replace(/\/+$/, ""),
    []
  );

  const subtotal = useMemo(
    () =>
      cartItems.reduce(
        (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 1),
        0
      ),
    [cartItems]
  );
  const shippingFee = subtotal > 0 ? 40 : 0;
  const totalAmount = subtotal + shippingFee;

  const setSafePreviewUrl = (nextUrl) => {
    if (previewUrlRef.current && previewUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = nextUrl;
    setSlipPreview(nextUrl);
  };

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const fetchMyOrders = async (
    targetUserId = activeUser?.id,
    targetPhone = phone
  ) => {
    const cleanPhone = String(targetPhone || "").trim();
    if (!targetUserId && !cleanPhone) return;

    setLoadingOrders(true);
    try {
      const params = new URLSearchParams();
      if (targetUserId) params.set("user_id", String(targetUserId));
      if (cleanPhone) params.set("phone", cleanPhone);

      const res = await fetch(`${apiBase}/api/orders/my?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.ok) {
        setMyOrders(Array.isArray(data.orders) ? data.orders : []);
      }
    } catch {
      // ignore fetch orders error
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    if (activeUser?.id || phone.trim()) {
      fetchMyOrders(activeUser?.id, phone);
    }
  }, [activeUser?.id]);

  const handleSlipChange = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;

    setErrorMsg("");
    setCompressing(true);
    try {
      const compressed = await compressImageFile(rawFile, {
        maxWidth: 1280,
        quality: 0.78,
      });
      setSlipFile(compressed);
      setSlipMeta({
        originalKB: Math.round(rawFile.size / 1024),
        compressedKB: Math.round(compressed.size / 1024),
      });
      setSafePreviewUrl(URL.createObjectURL(compressed));
    } catch (err) {
      setErrorMsg(err.message || "เกิดข้อผิดพลาดในการบีบอัดไฟล์สลิป");
    } finally {
      setCompressing(false);
    }
  };

  const handleRemoveSlip = () => {
    setSlipFile(null);
    setSlipMeta(null);
    setSafePreviewUrl("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    const cleanName = customerName.trim();
    const cleanPhone = phone.trim();
    const cleanAddress = address.trim();

    if (!cleanName || !cleanPhone || !cleanAddress) {
      setErrorMsg("กรุณากรอกชื่อผู้รับ เบอร์โทรศัพท์ และที่อยู่จัดส่งให้ครบถ้วน");
      return;
    }

    if (cartItems.length === 0) {
      setErrorMsg("ไม่มีสินค้าในตะกร้า");
      return;
    }

    if (paymentMethod !== "cod" && !slipFile) {
      setErrorMsg("กรุณาแนบรูปสลิปการโอนเงินก่อนยืนยันชำระเงิน");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      if (activeUser?.id) {
        formData.append("user_id", String(activeUser.id));
      }
      formData.append("customer_name", cleanName);
      formData.append("phone", cleanPhone);
      formData.append("address", cleanAddress);
      formData.append("payment_method", paymentMethod);
      formData.append("items", JSON.stringify(cartItems));

      if (slipFile) {
        formData.append("slip", slipFile, slipFile.name);
      }

      const res = await fetch(`${apiBase}/api/orders`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ไม่สามารถบันทึกคำสั่งซื้อได้");
      }

      try {
        localStorage.setItem(PHONE_STORAGE_KEY, cleanPhone);
      } catch {
        // ignore storage error
      }

      setSuccessMsg(
        `ส่งคำสั่งซื้อ #${data.order.id} และอัปโหลดสลิปเรียบร้อยแล้ว กำลังรอแอดมินตรวจสอบ`
      );
      handleRemoveSlip();
      if (onClearCart) onClearCart();
      if (onOrderSuccess) onOrderSuccess(data.order);

      await fetchMyOrders(activeUser?.id, cleanPhone);
    } catch (err) {
      setErrorMsg(err.message || "เกิดข้อผิดพลาดในการส่งข้อมูล");
    } finally {
      setSubmitting(false);
    }
  };

  const goBack = onBackToShop || onBack;

  return (
    <div
      className={`min-h-screen py-8 px-4 transition-colors ${
        darkMode ? "bg-slate-950 text-slate-100" : "bg-slate-50 text-slate-900"
      }`}
    >
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">จ่ายเงินและชำระสินค้า</h1>
            <p className="text-sm text-indigo-600 dark:text-indigo-400">
              ตรวจสอบรายการสินค้า กรอกที่อยู่จัดส่ง และยืนยันการชำระเงิน
            </p>
          </div>
          {goBack && (
            <button
              type="button"
              onClick={goBack}
              className={`rounded-full border px-4 py-2 text-sm font-medium shadow-sm transition ${
                darkMode
                  ? "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              ← กลับไปเลือกสินค้า
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* ซ้าย: รายการสินค้าในตะกร้า */}
          <div
            className={`rounded-2xl p-6 shadow-sm ${
              darkMode ? "bg-slate-900" : "bg-white"
            }`}
          >
            <h2 className="mb-4 text-base font-bold">
              รายการสินค้าในตะกร้า ({cartItems.length} รายการ)
            </h2>

            {cartItems.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-400">
                ยังไม่มีสินค้าในตะกร้า
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {cartItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-4"
                  >
                    <div>
                      <p className="font-semibold">{item.name}</p>
                      <p className="text-xs text-slate-500">
                        ชิ้นละ ฿{Number(item.price).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      {onUpdateQty && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.id, item.qty - 1)}
                            className="h-7 w-7 rounded-lg bg-slate-100 text-sm font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                          >
                            -
                          </button>
                          <span className="w-5 text-center text-sm font-medium">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.id, item.qty + 1)}
                            className="h-7 w-7 rounded-lg bg-slate-100 text-sm font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                          >
                            +
                          </button>
                        </div>
                      )}

                      <span className="min-w-[64px] text-right font-bold text-indigo-600 dark:text-indigo-400">
                        ฿{(Number(item.price) * Number(item.qty)).toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ขวา: ข้อมูลจัดส่งและการชำระเงิน */}
          <form
            onSubmit={handleSubmit}
            className={`rounded-2xl p-6 shadow-sm space-y-4 ${
              darkMode ? "bg-slate-900" : "bg-white"
            }`}
          >
            <h2 className="text-base font-bold">ข้อมูลจัดส่งและการชำระเงิน</h2>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                ชื่อผู้รับสินค้า
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="ชื่อ-นามสกุล ผู้รับสินค้า"
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 ${
                  darkMode
                    ? "border-slate-700 bg-slate-800 text-white"
                    : "border-slate-200 bg-white text-slate-900"
                }`}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                เบอร์โทรศัพท์
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="08x-xxx-xxxx"
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 ${
                  darkMode
                    ? "border-slate-700 bg-slate-800 text-white"
                    : "border-slate-200 bg-white text-slate-900"
                }`}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                ที่อยู่จัดส่ง
              </label>
              <textarea
                rows={3}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="บ้านเลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์"
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 ${
                  darkMode
                    ? "border-slate-700 bg-slate-800 text-white"
                    : "border-slate-200 bg-white text-slate-900"
                }`}
              />
            </div>

            {/* วิธีชำระเงิน */}
            <div>
              <label className="mb-2 block text-xs font-medium text-slate-500">
                วิธีชำระเงิน
              </label>
              <div className="space-y-2.5">
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                    paymentMethod === "promptpay"
                      ? "border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30"
                      : "border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    value="promptpay"
                    checked={paymentMethod === "promptpay"}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="mt-1 accent-indigo-600"
                  />
                  <div>
                    <p className="text-sm font-semibold">พร้อมเพย์ / สแกน QR</p>
                    <p className="text-xs text-slate-500">
                      สแกน QR Code พร้อมเพย์ตามยอดที่ระบุและแนบสลิป
                    </p>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                    paymentMethod === "bank_transfer"
                      ? "border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30"
                      : "border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    value="bank_transfer"
                    checked={paymentMethod === "bank_transfer"}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="mt-1 accent-indigo-600"
                  />
                  <div>
                    <p className="text-sm font-semibold">โอนเงินผ่านบัญชีธนาคาร</p>
                    <p className="text-xs text-slate-500">
                      โอนเข้าบัญชีร้านค้าและส่งหลักฐานการโอน
                    </p>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                    paymentMethod === "cod"
                      ? "border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30"
                      : "border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    value="cod"
                    checked={paymentMethod === "cod"}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="mt-1 accent-indigo-600"
                  />
                  <div>
                    <p className="text-sm font-semibold">เก็บเงินปลายทาง (COD)</p>
                    <p className="text-xs text-slate-500">
                      ชำระเงินสดหรือโอนกับพนักงานส่งของเมื่อได้รับสินค้า
                    </p>
                  </div>
                </label>
              </div>
            </div>

            {/* QR / บัญชีโอน + อัปโหลดสลิป (บีบอัดอัตโนมัติ) */}
            {paymentMethod !== "cod" && (
              <div className="space-y-4 rounded-2xl border border-indigo-100 bg-indigo-50/30 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20">
                {paymentMethod === "promptpay" ? (
                  <div className="text-center">
                    <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      QR Code พร้อมเพย์
                    </p>
                    <p className="mt-1 text-xs font-semibold">
                      ชื่อบัญชี: กฤตพัฒน์ วรน้อม
                    </p>
                    <p className="text-xs text-slate-500">
                      พร้อมเพย์: 0987150434
                    </p>
                    <div className="mx-auto my-3 flex h-44 w-44 items-center justify-center rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
                      <img
                        src={`https://promptpay.io/0987150434/${totalAmount}.png`}
                        alt="PromptPay QR Code"
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                      ยอดโอน: ฿{totalAmount.toLocaleString()}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <p className="font-semibold">บัญชีธนาคารสำหรับโอนชำระ</p>
                    <p className="mt-1">ชื่อบัญชี: กฤตพัฒน์ วรน้อม</p>
                    <p>พร้อมเพย์ / เลขบัญชี: 0987150434</p>
                    <p className="mt-1 font-bold text-indigo-600 dark:text-indigo-400">
                      ยอดโอน: ฿{totalAmount.toLocaleString()}
                    </p>
                  </div>
                )}

                <div className="rounded-xl border border-dashed border-indigo-300 bg-white p-3.5 dark:border-indigo-700 dark:bg-slate-900">
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-xs font-semibold">
                      แนบสลิปการโอนเงิน (บีบอัดไฟล์อัตโนมัติ)
                    </label>
                    {slipFile && (
                      <button
                        type="button"
                        onClick={handleRemoveSlip}
                        className="text-xs text-rose-500 hover:underline"
                      >
                        ลบรูปสลิป
                      </button>
                    )}
                  </div>

                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleSlipChange}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:px-3 py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-indigo-700"
                  />

                  {compressing && (
                    <p className="mt-2 text-xs text-indigo-600">
                      กำลังบีบอัดรูปสลิป...
                    </p>
                  )}

                  {slipMeta && !compressing && (
                    <p className="mt-2 text-xs text-emerald-600 dark:text-emerald-400">
                      บีบอัดแล้ว: {slipMeta.originalKB} KB → {slipMeta.compressedKB} KB
                    </p>
                  )}

                  {slipPreview && (
                    <div className="mt-3 flex justify-center rounded-lg border border-slate-100 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
                      <img
                        src={slipPreview}
                        alt="ตัวอย่างสลิปการโอนเงิน"
                        className="max-h-56 rounded-md object-contain"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* สรุปยอด */}
            <div
              className={`rounded-xl p-4 space-y-1.5 text-sm ${
                darkMode ? "bg-slate-800/70" : "bg-slate-50"
              }`}
            >
              <div className="flex justify-between text-slate-500">
                <span>ค่าสินค้า</span>
                <span>฿{subtotal.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>ค่าจัดส่ง</span>
                <span>฿{shippingFee.toLocaleString()}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-indigo-600 dark:border-slate-700 dark:text-indigo-400">
                <span>ยอดที่ต้องชำระ</span>
                <span>฿{totalAmount.toLocaleString()}</span>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-600">
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700">
                {successMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || compressing}
              className="w-full rounded-xl bg-indigo-600 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {submitting
                ? "กำลังอัปโหลดสลิปและบันทึกคำสั่งซื้อ..."
                : `ยืนยันชำระเงิน ฿${totalAmount.toLocaleString()}`}
            </button>
          </form>
        </div>

        {/* ส่วนตรวจสอบสถานะคำสั่งซื้อของผู้ใช้ */}
        <div
          className={`rounded-2xl p-6 shadow-sm ${
            darkMode ? "bg-slate-900" : "bg-white"
          }`}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">สถานะคำสั่งซื้อของฉัน</h2>
              <p className="text-xs text-slate-500">
                ติดตามผลการตรวจสอบสลิปและการจัดส่งสินค้าแบบเรียลไทม์
              </p>
            </div>
            <button
              type="button"
              onClick={() => fetchMyOrders(activeUser?.id, phone)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {loadingOrders ? "กำลังโหลด..." : "รีเฟรชสถานะ"}
            </button>
          </div>

          {myOrders.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">
              ยังไม่มีประวัติคำสั่งซื้อที่แสดงในรายการนี้
            </p>
          ) : (
            <div className="space-y-3">
              {myOrders.map((ord) => {
                const st = STATUS_LABELS[ord.status] || {
                  text: ord.status,
                  badge: "bg-slate-100 text-slate-700 border-slate-200",
                };
                const itemsList = Array.isArray(ord.items_json)
                  ? ord.items_json
                  : [];

                return (
                  <div
                    key={ord.id}
                    className={`rounded-xl border p-4 ${
                      darkMode
                        ? "border-slate-800 bg-slate-950/50"
                        : "border-slate-100 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold text-sm">
                          คำสั่งซื้อ #{ord.id}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${st.badge}`}
                        >
                          {st.text}
                        </span>
                      </div>
                      <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                        ฿{Number(ord.total_amount || 0).toLocaleString()}
                      </span>
                    </div>

                    <div className="mt-2 text-xs text-slate-500">
                      {itemsList
                        .map((i) => `${i.name} x${i.qty}`)
                        .join(", ")}
                    </div>

                    {ord.slip_url && (
                      <div className="mt-2">
                        <a
                          href={ord.slip_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          ดูสลิปที่อัปโหลด →
                        </a>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}