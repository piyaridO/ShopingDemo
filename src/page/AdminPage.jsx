import { useEffect, useMemo, useState } from "react";

const ORDER_STATUS_META = {
  paid_or_submitted: {
    label: "รอตรวจสอบสลิป",
    badge: "bg-amber-100 text-amber-800 border-amber-200",
  },
  verified: {
    label: "อนุมัติแล้ว",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  shipping: {
    label: "กำลังจัดส่ง",
    badge: "bg-sky-100 text-sky-800 border-sky-200",
  },
  completed: {
    label: "สำเร็จแล้ว",
    badge: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
  cancelled: {
    label: "ยกเลิกแล้ว",
    badge: "bg-rose-100 text-rose-800 border-rose-200",
  },
};

export default function AdminPage({
  user = null,
  currentUser = null,
  darkMode = false,
  onBackToShop,
  onBack,
  onProductsChanged,
}) {
  const activeUser = user || currentUser;
  const adminEmail = String(activeUser?.email || "").trim().toLowerCase();
  const isAdmin = activeUser?.role === "admin";

  const [activeTab, setActiveTab] = useState("products");

  // --- Orders state ---
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [previewSlipUrl, setPreviewSlipUrl] = useState("");

  // --- Products state ---
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [editingProductId, setEditingProductId] = useState(null);
  const [productName, setProductName] = useState("");
  const [productCategory, setProductCategory] = useState("ทั่วไป");
  const [productPrice, setProductPrice] = useState("");
  const [productTag, setProductTag] = useState("ใหม่");
  const [productImageUrl, setProductImageUrl] = useState("");
  const [productFile, setProductFile] = useState(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [deletingProductId, setDeletingProductId] = useState(null);

  const apiBase = useMemo(
    () => (import.meta.env.VITE_API_URL || "").replace(/\/+$/, ""),
    []
  );

  const resetProductForm = () => {
    setEditingProductId(null);
    setProductName("");
    setProductCategory("ทั่วไป");
    setProductPrice("");
    setProductTag("ใหม่");
    setProductImageUrl("");
    setProductFile(null);
  };

  const startEditProduct = (prod) => {
    setErrorMsg("");
    setSuccessMsg("");
    setEditingProductId(prod.id);
    setProductName(prod.name || "");
    setProductCategory(prod.category || "ทั่วไป");
    setProductPrice(String(prod.price ?? ""));
    setProductTag(prod.tag || "ใหม่");
    setProductImageUrl(prod.image_url || "");
    setProductFile(null);
  };

  const loadOrders = async () => {
    if (!adminEmail) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${apiBase}/api/admin/orders`, {
        headers: {
          "x-admin-email": adminEmail,
        },
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ไม่สามารถโหลดรายการคำสั่งซื้อได้");
      }
      setOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch (err) {
      setErrorMsg(err.message || "เกิดข้อผิดพลาดในการโหลดข้อมูล");
    } finally {
      setLoading(false);
    }
  };

  const loadProducts = async () => {
    setLoadingProducts(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${apiBase}/api/products`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ไม่สามารถโหลดรายการสินค้าได้");
      }
      setProducts(Array.isArray(data.products) ? data.products : []);
    } catch (err) {
      setErrorMsg(err.message || "เกิดข้อผิดพลาดในการโหลดสินค้า");
    } finally {
      setLoadingProducts(false);
    }
  };

  useEffect(() => {
    if (isAdmin && adminEmail) {
      loadOrders();
      loadProducts();
    }
  }, [isAdmin, adminEmail]);

  const handleUpdateStatus = async (orderId, nextStatus) => {
    if (!adminEmail) return;
    setUpdatingId(orderId);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`${apiBase}/api/admin/orders/${orderId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-admin-email": adminEmail,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "อัปเดตสถานะไม่สำเร็จ");
      }

      setOrders((prev) =>
        prev.map((ord) =>
          ord.id === orderId ? { ...ord, status: nextStatus } : ord
        )
      );
    } catch (err) {
      setErrorMsg(err.message || "เกิดข้อผิดพลาดในการเปลี่ยนสถานะ");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteOrder = async (orderId) => {
    if (!adminEmail) return;
    const confirmed = window.confirm(
      `ต้องการลบคำสั่งซื้อ #${orderId} ออกจากระบบใช่หรือไม่?`
    );
    if (!confirmed) return;

    setDeletingId(orderId);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`${apiBase}/api/admin/orders/${orderId}`, {
        method: "DELETE",
        headers: {
          "x-admin-email": adminEmail,
        },
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ลบคำสั่งซื้อไม่สำเร็จ");
      }

      setOrders((prev) => prev.filter((ord) => ord.id !== orderId));
      if (previewSlipUrl) {
        setPreviewSlipUrl("");
      }
    } catch (err) {
      setErrorMsg(err.message || "เกิดข้อผิดพลาดในการลบคำสั่งซื้อ");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    const cleanName = productName.trim();
    const numericPrice = Number(productPrice);

    if (!cleanName) {
      setErrorMsg("กรุณากรอกชื่อสินค้า");
      return;
    }
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      setErrorMsg("กรุณากรอกราคาสินค้าให้ถูกต้อง");
      return;
    }

    setSavingProduct(true);
    try {
      let finalImageUrl = productImageUrl.trim() || null;

      if (productFile) {
        const uploadData = new FormData();
        uploadData.append("file", productFile, productFile.name);
        uploadData.append("folder", "products");
        const upRes = await fetch(`${apiBase}/api/upload`, {
          method: "POST",
          body: uploadData,
        });
        const upJson = await upRes.json();
        if (!upRes.ok || !upJson.ok || !upJson.url) {
          throw new Error(upJson.error || "อัปโหลดรูปสินค้าไม่สำเร็จ");
        }
        finalImageUrl = upJson.url;
      }

      const isEditing = Boolean(editingProductId);
      const endpoint = isEditing
        ? `${apiBase}/api/admin/products/${editingProductId}`
        : `${apiBase}/api/products`;
      const method = isEditing ? "PUT" : "POST";

      const headers = {
        "Content-Type": "application/json",
      };
      if (isEditing && adminEmail) {
        headers["x-admin-email"] = adminEmail;
      }

      const res = await fetch(endpoint, {
        method,
        headers,
        body: JSON.stringify({
          name: cleanName,
          category: productCategory.trim() || "ทั่วไป",
          price: numericPrice,
          tag: productTag.trim() || "ใหม่",
          image_url: finalImageUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(
          data.error || (isEditing ? "แก้ไขสินค้าไม่สำเร็จ" : "เพิ่มสินค้าไม่สำเร็จ")
        );
      }

      if (isEditing) {
        setProducts((prev) =>
          prev.map((p) => (p.id === editingProductId ? data.product : p))
        );
        setSuccessMsg(`แก้ไขสินค้า "${data.product.name}" เรียบร้อยแล้ว`);
      } else {
        setProducts((prev) => [data.product, ...prev]);
        setSuccessMsg(`เพิ่มสินค้า "${data.product.name}" เรียบร้อยแล้ว`);
      }

      resetProductForm();
      if (onProductsChanged) onProductsChanged();
    } catch (err) {
      setErrorMsg(err.message || "เกิดข้อผิดพลาดในการบันทึกสินค้า");
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (productId, name) => {
    if (!adminEmail) return;
    const confirmed = window.confirm(`ต้องการลบสินค้า "${name}" ใช่หรือไม่?`);
    if (!confirmed) return;

    setDeletingProductId(productId);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`${apiBase}/api/admin/products/${productId}`, {
        method: "DELETE",
        headers: {
          "x-admin-email": adminEmail,
        },
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ลบสินค้าไม่สำเร็จ");
      }

      setProducts((prev) => prev.filter((p) => p.id !== productId));
      if (editingProductId === productId) {
        resetProductForm();
      }
      setSuccessMsg(`ลบสินค้า "${name}" เรียบร้อยแล้ว`);
      if (onProductsChanged) onProductsChanged();
    } catch (err) {
      setErrorMsg(err.message || "เกิดข้อผิดพลาดในการลบสินค้า");
    } finally {
      setDeletingProductId(null);
    }
  };

  const goBack = onBackToShop || onBack;

  if (!activeUser || !isAdmin) {
    return (
      <div
        className={`min-h-screen py-12 px-4 ${
          darkMode ? "bg-slate-950 text-slate-100" : "bg-slate-50 text-slate-900"
        }`}
      >
        <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm dark:border-rose-900 dark:bg-slate-900">
          <h1 className="text-lg font-bold text-rose-600">
            ไม่มีสิทธิ์เข้าถึงหน้าผู้ดูแลระบบ (Admin)
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            กรุณาเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์ผู้ดูแลระบบก่อนใช้งานหน้านี้
          </p>
          {goBack && (
            <button
              type="button"
              onClick={goBack}
              className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              กลับไปหน้าร้านค้า
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen py-8 px-4 transition-colors ${
        darkMode ? "bg-slate-950 text-slate-100" : "bg-slate-50 text-slate-900"
      }`}
    >
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">ระบบจัดการร้านค้า (Admin)</h1>
            <p className="text-xs text-slate-500">
              ตรวจสอบสลิปคำสั่งซื้อ จัดการสถานะ และเพิ่ม/แก้ไข/ลบรายการสินค้า
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => (activeTab === "orders" ? loadOrders() : loadProducts())}
              disabled={loading || loadingProducts}
              className={`rounded-xl border px-4 py-2 text-sm font-medium transition ${
                darkMode
                  ? "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {loading || loadingProducts ? "กำลังโหลด..." : "รีเฟรชรายการ"}
            </button>
            {goBack && (
              <button
                type="button"
                onClick={goBack}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                กลับหน้าร้านค้า
              </button>
            )}
          </div>
        </div>

        <div className="flex gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveTab("orders");
              setErrorMsg("");
              setSuccessMsg("");
            }}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
              activeTab === "orders"
                ? "bg-indigo-600 text-white"
                : darkMode
                ? "bg-slate-900 text-slate-300 hover:bg-slate-800"
                : "bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            คำสั่งซื้อและสลิป ({orders.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("products");
              setErrorMsg("");
              setSuccessMsg("");
            }}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
              activeTab === "products"
                ? "bg-indigo-600 text-white"
                : darkMode
                ? "bg-slate-900 text-slate-300 hover:bg-slate-800"
                : "bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            เพิ่มและจัดการสินค้า ({products.length})
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {successMsg}
          </div>
        )}

        {activeTab === "orders" && (
          <>
            {loading && orders.length === 0 ? (
              <div
                className={`rounded-2xl p-10 text-center text-sm text-slate-400 ${
                  darkMode ? "bg-slate-900" : "bg-white"
                }`}
              >
                กำลังโหลดรายการคำสั่งซื้อ...
              </div>
            ) : orders.length === 0 ? (
              <div
                className={`rounded-2xl p-10 text-center text-sm text-slate-400 ${
                  darkMode ? "bg-slate-900" : "bg-white"
                }`}
              >
                ยังไม่มีคำสั่งซื้อในระบบ
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => {
                  const meta = ORDER_STATUS_META[order.status] || {
                    label: order.status,
                    badge: "bg-slate-100 text-slate-700 border-slate-200",
                  };
                  const items = Array.isArray(order.items_json)
                    ? order.items_json
                    : [];
                  const isBusy =
                    updatingId === order.id || deletingId === order.id;

                  return (
                    <div
                      key={order.id}
                      className={`rounded-2xl border p-5 shadow-sm ${
                        darkMode
                          ? "border-slate-800 bg-slate-900"
                          : "border-slate-200/80 bg-white"
                      }`}
                    >
                      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                        <div className="space-y-2 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="text-base font-bold">
                              คำสั่งซื้อ #{order.id}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.badge}`}
                            >
                              {meta.label}
                            </span>
                            <span className="text-xs text-slate-400">
                              วิธีชำระ: {order.payment_method}
                            </span>
                          </div>

                          <div className="text-sm text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">ผู้รับ:</span>{" "}
                            {order.customer_name} ({order.phone})
                          </div>
                          <div className="text-xs text-slate-500">
                            <span className="font-semibold">ที่อยู่:</span>{" "}
                            {order.address}
                          </div>

                          <div className="pt-1">
                            <p className="text-xs font-semibold text-slate-500 mb-1">
                              รายการสินค้า:
                            </p>
                            <ul className="space-y-0.5 text-xs text-slate-700 dark:text-slate-300">
                              {items.map((item, idx) => (
                                <li key={`${order.id}-${idx}`}>
                                  - {item.name} × {item.qty} (ชิ้นละ ฿
                                  {Number(item.price || 0).toLocaleString()})
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="pt-1 text-base font-bold text-indigo-600 dark:text-indigo-400">
                            ยอดรวมทั้งหมด: ฿
                            {Number(order.total_amount || 0).toLocaleString()}
                          </div>
                        </div>

                        <div className="w-full sm:w-52 shrink-0">
                          <p className="mb-1.5 text-xs font-semibold text-slate-500">
                            สลิปการโอนเงิน
                          </p>
                          {order.slip_url ? (
                            <div className="space-y-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewSlipUrl(order.slip_url)}
                                className="block w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950"
                              >
                                <img
                                  src={order.slip_url}
                                  alt={`สลิปคำสั่งซื้อ #${order.id}`}
                                  className="h-40 w-full object-contain hover:scale-105 transition-transform"
                                />
                              </button>
                              <div className="flex items-center justify-between text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => setPreviewSlipUrl(order.slip_url)}
                                  className="text-indigo-600 hover:underline dark:text-indigo-400"
                                >
                                  ขยายดูรูป
                                </button>
                                <a
                                  href={order.slip_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-slate-500 hover:underline"
                                >
                                  เปิดแท็บใหม่ ↗
                                </a>
                              </div>
                            </div>
                          ) : (
                            <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400 dark:border-slate-700">
                              ไม่มีไฟล์สลิป
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col gap-2 w-full sm:w-48 shrink-0">
                          <p className="text-xs font-semibold text-slate-500">
                            การดำเนินการ
                          </p>

                          <button
                            type="button"
                            disabled={isBusy || order.status === "verified"}
                            onClick={() =>
                              handleUpdateStatus(order.id, "verified")
                            }
                            className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {order.status === "verified"
                              ? "✓ อนุมัติแล้ว"
                              : "อนุมัติยอดเงิน"}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || order.status === "shipping"}
                            onClick={() =>
                              handleUpdateStatus(order.id, "shipping")
                            }
                            className="w-full rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-sky-700 disabled:opacity-50"
                          >
                            กำลังจัดส่ง
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || order.status === "completed"}
                            onClick={() =>
                              handleUpdateStatus(order.id, "completed")
                            }
                            className="w-full rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                          >
                            จัดส่งสำเร็จ
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || order.status === "cancelled"}
                            onClick={() =>
                              handleUpdateStatus(order.id, "cancelled")
                            }
                            className="w-full rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400"
                          >
                            ยกเลิกคำสั่งซื้อ
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteOrder(order.id)}
                            className="w-full rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                          >
                            {deletingId === order.id ? "กำลังลบ..." : "ลบรายการ"}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeTab === "products" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <form
              onSubmit={handleSaveProduct}
              className={`rounded-2xl border p-5 shadow-sm space-y-4 lg:col-span-1 h-fit ${
                darkMode
                  ? "border-slate-800 bg-slate-900"
                  : "border-slate-200/80 bg-white"
              }`}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">
                  {editingProductId ? `แก้ไขสินค้า #${editingProductId}` : "เพิ่มสินค้าใหม่"}
                </h2>
                {editingProductId && (
                  <button
                    type="button"
                    onClick={resetProductForm}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700"
                  >
                    ยกเลิกแก้ไข
                  </button>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">
                  ชื่อสินค้า *
                </label>
                <input
                  type="text"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="เช่น เสื้อแขนยาว"
                  className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none focus:border-indigo-500 ${
                    darkMode
                      ? "border-slate-700 bg-slate-800 text-white"
                      : "border-slate-200 bg-white text-slate-900"
                  }`}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">
                  หมวดหมู่
                </label>
                <input
                  type="text"
                  value={productCategory}
                  onChange={(e) => setProductCategory(e.target.value)}
                  placeholder="ทั่วไป"
                  className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none focus:border-indigo-500 ${
                    darkMode
                      ? "border-slate-700 bg-slate-800 text-white"
                      : "border-slate-200 bg-white text-slate-900"
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">
                    ราคา (บาท) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={productPrice}
                    onChange={(e) => setProductPrice(e.target.value)}
                    placeholder="250"
                    className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none focus:border-indigo-500 ${
                      darkMode
                        ? "border-slate-700 bg-slate-800 text-white"
                        : "border-slate-200 bg-white text-slate-900"
                    }`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">
                    ป้ายกำกับ (Tag)
                  </label>
                  <input
                    type="text"
                    value={productTag}
                    onChange={(e) => setProductTag(e.target.value)}
                    placeholder="ใหม่"
                    className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none focus:border-indigo-500 ${
                      darkMode
                        ? "border-slate-700 bg-slate-800 text-white"
                        : "border-slate-200 bg-white text-slate-900"
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">
                  อัปโหลดรูปสินค้า (เข้า R2)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setProductFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:px-3 py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-indigo-700"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">
                  หรือระบุลิงก์รูปภาพ (Image URL)
                </label>
                <input
                  type="text"
                  value={productImageUrl}
                  onChange={(e) => setProductImageUrl(e.target.value)}
                  placeholder="https://..."
                  className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none focus:border-indigo-500 ${
                    darkMode
                      ? "border-slate-700 bg-slate-800 text-white"
                      : "border-slate-200 bg-white text-slate-900"
                  }`}
                />
              </div>

              <button
                type="submit"
                disabled={savingProduct}
                className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingProduct
                  ? "กำลังบันทึก..."
                  : editingProductId
                  ? "บันทึกการแก้ไขสินค้า"
                  : "+ บันทึกสินค้าใหม่"}
              </button>
            </form>

            <div
              className={`rounded-2xl border p-5 shadow-sm lg:col-span-2 ${
                darkMode
                  ? "border-slate-800 bg-slate-900"
                  : "border-slate-200/80 bg-white"
              }`}
            >
              <h2 className="mb-4 text-base font-bold">
                รายการสินค้าทั้งหมด ({products.length})
              </h2>

              {loadingProducts && products.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-400">
                  กำลังโหลดรายการสินค้า...
                </p>
              ) : products.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-400">
                  ยังไม่มีสินค้าในระบบ
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {products.map((prod) => (
                    <div
                      key={prod.id}
                      className="flex items-center justify-between gap-4 py-3.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {prod.image_url ? (
                          <img
                            src={prod.image_url}
                            alt={prod.name}
                            className="h-14 w-14 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                          />
                        ) : (
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 text-[11px] text-slate-400 dark:border-slate-700">
                            ไม่มีรูป
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-bold">
                              {prod.name}
                            </p>
                            {prod.tag && (
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                                {prod.tag}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            หมวดหมู่: {prod.category || "ทั่วไป"} • ราคา ฿
                            {Number(prod.price || 0).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEditProduct(prod)}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          แก้ไข
                        </button>

                        <button
                          type="button"
                          disabled={deletingProductId === prod.id}
                          onClick={() => handleDeleteProduct(prod.id, prod.name)}
                          className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                        >
                          {deletingProductId === prod.id ? "กำลังลบ..." : "ลบ"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {previewSlipUrl && (
        <div
          onClick={() => setPreviewSlipUrl("")}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-2xl overflow-auto rounded-2xl bg-white p-4 shadow-xl dark:bg-slate-900"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-bold">หลักฐานการโอนเงิน (สลิป)</span>
              <button
                type="button"
                onClick={() => setPreviewSlipUrl("")}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
              >
                ปิด
              </button>
            </div>
            <img
              src={previewSlipUrl}
              alt="สลิปขนาดเต็ม"
              className="max-h-[75vh] w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}