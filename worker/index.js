import postgres from "postgres";
import crypto from "crypto";

function normalizePgConnectionString(rawConnStr, isHyperdrive) {
  try {
    const parsed = new URL(rawConnStr);
    if (!isHyperdrive) {
      parsed.searchParams.set("sslmode", "require");
    }
    return parsed.toString();
  } catch {
    return rawConnStr;
  }
}

function createSqlClient(env) {
  const isHyperdrive = Boolean(env.HYPERDRIVE?.connectionString);
  const rawConnStr =
    env.HYPERDRIVE?.connectionString ||
    env.HYPERDRIVE_CONNECTION_STRING ||
    env.AIVEN_DATABASE_URL;

  if (!rawConnStr) {
    throw new Error("Missing HYPERDRIVE binding or AIVEN_DATABASE_URL");
  }

  const connStr = normalizePgConnectionString(rawConnStr, isHyperdrive);

  return {
    connStr,
    sql: postgres(connStr, {
      max: 1,
      connect_timeout: 10,
      idle_timeout: 5,
      prepare: false,
      ...(isHyperdrive ? {} : { ssl: "require" }),
    }),
  };
}

function hasR2S3Config(env) {
  return Boolean(
    env.R2_ACCOUNT_ID &&
      env.R2_ACCESS_KEY_ID &&
      env.R2_SECRET_ACCESS_KEY &&
      env.R2_BUCKET_NAME
  );
}

function toHex(buffer) {
  return [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(data) {
  const buf =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return toHex(hash);
}

async function hmacSha256(keyBytesOrStr, msgStr) {
  const keyBytes =
    typeof keyBytesOrStr === "string"
      ? new TextEncoder().encode(keyBytesOrStr)
      : keyBytesOrStr;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(msgStr)
  );
  return new Uint8Array(sig);
}

async function getSignatureKey(secretKey, dateStamp, region, service) {
  const kDate = await hmacSha256(`AWS4${secretKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

function encodeR2ObjectKey(key) {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

async function signedR2Request(method, key, env, bodyBytes = null, contentType = "") {
  const region = "auto";
  const service = "s3";
  const host = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const encodedKey = encodeR2ObjectKey(key);
  const canonicalUri = `/${encodeURIComponent(env.R2_BUCKET_NAME)}/${encodedKey}`;
  const endpointUrl = `https://${host}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const dateStamp = amzDate.slice(0, 8);

  const payloadHash = bodyBytes ? await sha256Hex(bodyBytes) : await sha256Hex("");

  const headerEntries = [
    ["host", host],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", amzDate],
  ];
  if (contentType && method === "PUT") {
    headerEntries.push(["content-type", contentType]);
  }
  headerEntries.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders =
    headerEntries.map(([k, v]) => `${k}:${v.trim()}`).join("\n") + "\n";
  const signedHeaders = headerEntries.map(([k]) => k).join(";");

  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = await getSignatureKey(
    env.R2_SECRET_ACCESS_KEY,
    dateStamp,
    region,
    service
  );
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${env.R2_ACCESS_KEY_ID}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const reqHeaders = {
    Host: host,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payloadHash,
    Authorization: authorization,
  };
  if (contentType && method === "PUT") {
    reqHeaders["Content-Type"] = contentType;
  }

  const res = await fetch(endpointUrl, {
    method,
    headers: reqHeaders,
    body: method === "PUT" ? bodyBytes : undefined,
  });

  if (!res.ok && !(method === "DELETE" && res.status === 404)) {
    const errText = await res.text().catch(() => "");
    throw new Error(`R2 ${method} failed (${res.status}): ${errText || res.statusText}`);
  }
}

function extractR2KeyFromUrl(imageUrl, env) {
  const rawUrl = String(imageUrl || "").trim();
  if (!rawUrl) return "";

  const publicBase = String(env.R2_PUBLIC_URL || "")
    .trim()
    .replace(/\/+$/, "");

  if (publicBase && rawUrl.startsWith(`${publicBase}/`)) {
    return decodeURIComponent(rawUrl.slice(publicBase.length + 1));
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.endsWith(".r2.dev")) {
      return decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
    }
  } catch {
    // กรณีไม่ได้เป็น URL เต็ม
  }

  return "";
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, originalHex] = storedHash.split(":");
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, "hex");
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

async function ensureSeedAdmin(sql, env, connStr) {
  const seedEmail = String(env.ADMIN_SEED_EMAIL || "").trim().toLowerCase();
  const seedPassword = String(env.ADMIN_SEED_PASSWORD || "");
  const seedName = String(env.ADMIN_SEED_NAME || "Admin").trim();

  if (!seedEmail || seedPassword.length < 6) return;

  const existing = await sql`
    SELECT id, role FROM users WHERE email = ${seedEmail}
  `;

  if (existing.length === 0) {
    const passwordHash = hashPassword(seedPassword);
    await sql`
      INSERT INTO users (name, email, password_hash, role)
      VALUES (${seedName}, ${seedEmail}, ${passwordHash}, 'admin')
    `;
  } else if (existing[0].role !== "admin") {
    await sql`
      UPDATE users SET role = 'admin' WHERE id = ${existing[0].id}
    `;
  }

  void connStr;
}

function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,x-admin-email",
    },
  });
}

async function requireAdmin(request, sql) {
  const adminEmail = String(request.headers.get("x-admin-email") || "")
    .trim()
    .toLowerCase();

  if (!adminEmail) {
    return {
      error: jsonRes(
        { ok: false, error: "กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลระบบ (Admin)" },
        401
      ),
    };
  }

  const rows = await sql`
    SELECT id, name, email, role FROM users WHERE email = ${adminEmail}
  `;
  const adminUser = rows[0];

  if (!adminUser || adminUser.role !== "admin") {
    return {
      error: jsonRes(
        { ok: false, error: "บัญชีนี้ไม่มีสิทธิ์เข้าถึงส่วนผู้ดูแลระบบ" },
        403
      ),
    };
  }

  return { adminUser };
}

function isUploadFileLike(entry) {
  return Boolean(
    entry &&
      typeof entry === "object" &&
      typeof entry.arrayBuffer === "function" &&
      Number(entry.size || 0) > 0
  );
}

async function uploadFileToR2(file, env, folder = "products") {
  if (!isUploadFileLike(file)) {
    throw new Error("ไม่พบไฟล์ที่อัปโหลด");
  }

  const arrayBuffer = await file.arrayBuffer();
  const originalSize = arrayBuffer.byteLength;
  if (originalSize > 15 * 1024 * 1024) {
    throw new Error("ไฟล์มีขนาดเกิน 15MB");
  }

  const bytes = new Uint8Array(arrayBuffer);
  const origName = String(file.name || "slip.jpg");
  const dotIdx = origName.lastIndexOf(".");
  const ext = dotIdx >= 0 ? origName.slice(dotIdx).toLowerCase() : ".jpg";
  const contentType = file.type || "image/jpeg";
  const safeFolder = String(folder || "products").replace(/[^a-zA-Z0-9_-]/g, "");
  const key = `${safeFolder}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}${ext}`;

  if (hasR2S3Config(env)) {
    await signedR2Request("PUT", key, env, bytes, contentType);
  } else if (env.R2_BUCKET) {
    await env.R2_BUCKET.put(key, bytes, {
      httpMetadata: { contentType },
    });
  } else {
    throw new Error("ยังตั้งค่า Cloudflare R2 ไม่ครบ");
  }

  const publicBase = String(env.R2_PUBLIC_URL || "").replace(/\/+$/, "");
  const url = publicBase ? `${publicBase}/${key}` : key;

  return {
    ok: true,
    storage: "cloudflare-r2",
    key,
    url,
    originalSize,
    compressedSize: bytes.byteLength,
  };
}

async function deleteFileFromR2(key, env) {
  const cleanKey = String(key || "").trim();
  if (!cleanKey) return;

  try {
    if (hasR2S3Config(env)) {
      await signedR2Request("DELETE", cleanKey, env);
    } else if (env.R2_BUCKET) {
      await env.R2_BUCKET.delete(cleanKey);
    }
  } catch {
    // ไม่ให้การลบไฟล์ R2 ที่ไม่พบขัดขวางการลบ record ในฐานข้อมูล
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type,x-admin-email",
        },
      });
    }

    let db = null;

    try {
      const url = new URL(request.url);
      const pathname = url.pathname;
      const method = request.method;

      if (pathname === "/api/health" && method === "GET") {
        db = createSqlClient(env);
        const rows = await db.sql`SELECT NOW() AS server_time`;
        return jsonRes({
          ok: true,
          mode: "cloudflare-worker",
          hyperdrive: Boolean(env.HYPERDRIVE),
          r2PublicUrl: env.R2_PUBLIC_URL || null,
          serverTime: rows[0].server_time,
        });
      }

      if (pathname === "/api/products" && method === "GET") {
        db = createSqlClient(env);
        const rows = await db.sql`
          SELECT id, name, category, price, tag, image_url, created_at, updated_at
          FROM products ORDER BY id DESC
        `;
        return jsonRes({ ok: true, products: rows });
      }

      if (pathname === "/api/products" && method === "POST") {
        const contentType = request.headers.get("content-type") || "";
        let name;
        let category = "ทั่วไป";
        let price = 0;
        let tag = "ใหม่";
        let image_url = null;

        if (contentType.includes("multipart/form-data")) {
          const formData = await request.formData();
          name = formData.get("name");
          category = formData.get("category") ?? "ทั่วไป";
          price = formData.get("price") ?? 0;
          tag = formData.get("tag") ?? "ใหม่";
          image_url = formData.get("image_url") || null;

          const file = formData.get("file");
          if (isUploadFileLike(file)) {
            const uploaded = await uploadFileToR2(file, env, "products");
            image_url = uploaded.url;
          }
        } else {
          const body = await request.json().catch(() => ({}));
          name = body.name;
          category = body.category ?? "ทั่วไป";
          price = body.price ?? 0;
          tag = body.tag ?? "ใหม่";
          image_url = body.image_url ?? null;
        }

        if (!name || !String(name).trim()) {
          return jsonRes({ ok: false, error: "กรุณาระบุชื่อสินค้า" }, 400);
        }

        const numericPrice = Number(price);
        if (Number.isNaN(numericPrice) || numericPrice < 0) {
          return jsonRes({ ok: false, error: "ราคาสินค้าไม่ถูกต้อง" }, 400);
        }

        db = createSqlClient(env);
        const rows = await db.sql`
          INSERT INTO products (name, category, price, tag, image_url)
          VALUES (
            ${String(name).trim()},
            ${String(category).trim() || "ทั่วไป"},
            ${numericPrice},
            ${String(tag).trim() || "ใหม่"},
            ${image_url || null}
          )
          RETURNING id, name, category, price, tag, image_url, created_at, updated_at
        `;
        return jsonRes({ ok: true, product: rows[0] }, 201);
      }

      if (pathname === "/api/upload" && method === "POST") {
        const formData = await request.formData();
        const file = formData.get("file") || formData.get("slip");
        const folder = String(formData.get("folder") || "products");
        const uploaded = await uploadFileToR2(file, env, folder);
        return jsonRes(uploaded);
      }

      if (pathname === "/api/auth/register" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const cleanName = String(body.name || "").trim();
        const cleanEmail = String(body.email || "").trim().toLowerCase();
        const rawPassword = String(body.password || "");

        if (!cleanName || !cleanEmail || rawPassword.length < 6) {
          return jsonRes(
            {
              ok: false,
              error: "กรุณากรอกชื่อ อีเมล และรหัสผ่านอย่างน้อย 6 ตัวอักษร",
            },
            400
          );
        }

        db = createSqlClient(env);
        const exists = await db.sql`
          SELECT id FROM users WHERE email = ${cleanEmail}
        `;
        if (exists.length > 0) {
          return jsonRes({ ok: false, error: "อีเมลนี้ถูกใช้งานแล้ว" }, 409);
        }

        const passwordHash = hashPassword(rawPassword);
        const rows = await db.sql`
          INSERT INTO users (name, email, password_hash, role)
          VALUES (${cleanName}, ${cleanEmail}, ${passwordHash}, 'user')
          RETURNING id, name, email, role, created_at
        `;
        return jsonRes({ ok: true, user: rows[0] }, 201);
      }

      if (pathname === "/api/auth/login" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const cleanEmail = String(body.email || "").trim().toLowerCase();
        const rawPassword = String(body.password || "");

        if (!cleanEmail || !rawPassword) {
          return jsonRes(
            { ok: false, error: "กรุณากรอกอีเมลและรหัสผ่าน" },
            400
          );
        }

        db = createSqlClient(env);
        await ensureSeedAdmin(db.sql, env, db.connStr);

        const rows = await db.sql`
          SELECT id, name, email, password_hash, role
          FROM users WHERE email = ${cleanEmail}
        `;
        const user = rows[0];
        if (!user || !verifyPassword(rawPassword, user.password_hash)) {
          return jsonRes(
            { ok: false, error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" },
            401
          );
        }

        return jsonRes({
          ok: true,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
          },
        });
      }

      if (pathname === "/api/orders/my" && method === "GET") {
        const rawUserId = url.searchParams.get("user_id");
        const phone = String(url.searchParams.get("phone") || "").trim();
        const userId = rawUserId ? Number(rawUserId) : null;

        if (!userId && !phone) {
          return jsonRes({ ok: true, orders: [] });
        }

        db = createSqlClient(env);
        let rows = [];
        if (userId && phone) {
          rows = await db.sql`
            SELECT id, user_id, customer_name, phone, address, payment_method, total_amount, items_json, slip_url, status, created_at
            FROM orders
            WHERE user_id = ${userId} OR phone = ${phone}
            ORDER BY id DESC
            LIMIT 30
          `;
        } else if (userId) {
          rows = await db.sql`
            SELECT id, user_id, customer_name, phone, address, payment_method, total_amount, items_json, slip_url, status, created_at
            FROM orders
            WHERE user_id = ${userId}
            ORDER BY id DESC
            LIMIT 30
          `;
        } else {
          rows = await db.sql`
            SELECT id, user_id, customer_name, phone, address, payment_method, total_amount, items_json, slip_url, status, created_at
            FROM orders
            WHERE phone = ${phone}
            ORDER BY id DESC
            LIMIT 30
          `;
        }

        return jsonRes({ ok: true, orders: rows });
      }

      if (pathname === "/api/orders" && method === "POST") {
        const contentType = request.headers.get("content-type") || "";

        let user_id = null;
        let customer_name = "";
        let phone = "";
        let address = "";
        let payment_method = "promptpay";
        let items = [];
        let slip_url = null;
        let slip_key = null;

        if (contentType.includes("multipart/form-data")) {
          const formData = await request.formData();
          const rawUserId = formData.get("user_id");
          user_id = rawUserId ? Number(rawUserId) : null;
          customer_name = formData.get("customer_name") || "";
          phone = formData.get("phone") || "";
          address = formData.get("address") || "";
          payment_method = formData.get("payment_method") || "promptpay";
          slip_url = formData.get("slip_url") || null;
          slip_key = formData.get("slip_key") || null;

          const rawItems = formData.get("items");
          if (typeof rawItems === "string") {
            items = JSON.parse(rawItems || "[]");
          } else if (Array.isArray(rawItems)) {
            items = rawItems;
          }

          const slipFile = formData.get("slip") || formData.get("file");
          if (isUploadFileLike(slipFile)) {
            const uploaded = await uploadFileToR2(slipFile, env, "slips");
            slip_url = uploaded.url;
            slip_key = uploaded.key;
          }
        } else {
          const body = await request.json().catch(() => ({}));
          user_id = body.user_id ?? null;
          customer_name = body.customer_name;
          phone = body.phone;
          address = body.address;
          payment_method = body.payment_method ?? "promptpay";
          items = body.items ?? [];
          slip_url = body.slip_url ?? null;
          slip_key = body.slip_key ?? null;
        }

        const cleanName = String(customer_name || "").trim();
        const cleanPhone = String(phone || "").trim();
        const cleanAddress = String(address || "").trim();
        const cleanPaymentMethod = String(payment_method || "promptpay");

        if (!cleanName || !cleanPhone || !cleanAddress) {
          return jsonRes(
            {
              ok: false,
              error: "กรุณากรอกชื่อผู้รับ เบอร์โทร และที่อยู่จัดส่งให้ครบถ้วน",
            },
            400
          );
        }
        if (!Array.isArray(items) || items.length === 0) {
          return jsonRes({ ok: false, error: "ไม่มีสินค้าในตะกร้า" }, 400);
        }

        if (cleanPaymentMethod !== "cod" && !slip_url) {
          return jsonRes(
            { ok: false, error: "กรุณาแนบรูปสลิปการโอนเงินก่อนยืนยันชำระเงิน" },
            400
          );
        }

        const subtotal = items.reduce(
          (sum, item) =>
            sum + Number(item.price || 0) * Number(item.qty || 1),
          0
        );
        const shippingFee = subtotal > 0 ? 40 : 0;
        const totalAmount = Number((subtotal + shippingFee).toFixed(2));

        db = createSqlClient(env);
        const rows = await db.sql`
          INSERT INTO orders (
            user_id, customer_name, phone, address, payment_method, total_amount, items_json, slip_url, slip_key, status
          )
          VALUES (
            ${user_id || null},
            ${cleanName},
            ${cleanPhone},
            ${cleanAddress},
            ${cleanPaymentMethod},
            ${totalAmount},
            ${db.sql.json(items)},
            ${slip_url},
            ${slip_key},
            'paid_or_submitted'
          )
          RETURNING id, customer_name, phone, address, payment_method, total_amount, items_json, slip_url, slip_key, status, created_at
        `;
        return jsonRes({ ok: true, order: rows[0] }, 201);
      }

      if (pathname.startsWith("/api/admin/")) {
        db = createSqlClient(env);
        await ensureSeedAdmin(db.sql, env, db.connStr);

        const auth = await requireAdmin(request, db.sql);
        if (auth.error) return auth.error;

        const productMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
        if (productMatch && method === "PUT") {
          const id = Number(productMatch[1]);
          if (!Number.isInteger(id) || id <= 0) {
            return jsonRes({ ok: false, error: "รหัสสินค้าไม่ถูกต้อง" }, 400);
          }
          const body = await request.json().catch(() => ({}));
          const { name, category, price, tag, image_url } = body;
          if (!name || !String(name).trim()) {
            return jsonRes(
              { ok: false, error: "กรุณาระบุชื่อสินค้า" },
              400
            );
          }
          const numericPrice = Number(price);
          if (Number.isNaN(numericPrice) || numericPrice < 0) {
            return jsonRes(
              { ok: false, error: "ราคาสินค้าไม่ถูกต้อง" },
              400
            );
          }

          const rows = await db.sql`
            UPDATE products
            SET
              name = ${String(name).trim()},
              category = ${String(category || "ทั่วไป").trim() || "ทั่วไป"},
              price = ${numericPrice},
              tag = ${String(tag || "ใหม่").trim() || "ใหม่"},
              image_url = ${image_url || null},
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ${id}
            RETURNING id, name, category, price, tag, image_url, created_at, updated_at
          `;
          if (rows.length === 0) {
            return jsonRes(
              { ok: false, error: "ไม่พบสินค้าที่ต้องการแก้ไข" },
              404
            );
          }
          return jsonRes({ ok: true, product: rows[0] });
        }

        if (productMatch && method === "DELETE") {
          const id = Number(productMatch[1]);
          if (!Number.isInteger(id) || id <= 0) {
            return jsonRes({ ok: false, error: "รหัสสินค้าไม่ถูกต้อง" }, 400);
          }
          const deletedRows = await db.sql`
            DELETE FROM products WHERE id = ${id} RETURNING id, image_url
          `;
          if (deletedRows.length === 0) {
            return jsonRes(
              { ok: false, error: "ไม่พบสินค้าที่ต้องการลบ" },
              404
            );
          }

          const imageKey = extractR2KeyFromUrl(deletedRows[0].image_url, env);
          if (imageKey) {
            await deleteFileFromR2(imageKey, env);
          }

          return jsonRes({ ok: true, deletedId: id });
        }

        if (pathname === "/api/admin/orders" && method === "GET") {
          const rows = await db.sql`
            SELECT id, user_id, customer_name, phone, address, payment_method, total_amount, items_json, slip_url, slip_key, status, created_at
            FROM orders ORDER BY id DESC
          `;
          return jsonRes({ ok: true, orders: rows });
        }

        const orderDeleteMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
        if (orderDeleteMatch && method === "DELETE") {
          const id = Number(orderDeleteMatch[1]);
          if (!Number.isInteger(id) || id <= 0) {
            return jsonRes(
              { ok: false, error: "รหัสคำสั่งซื้อไม่ถูกต้อง" },
              400
            );
          }

          const deletedRows = await db.sql`
            DELETE FROM orders WHERE id = ${id} RETURNING id, slip_key
          `;
          if (deletedRows.length === 0) {
            return jsonRes(
              { ok: false, error: "ไม่พบคำสั่งซื้อที่ต้องการลบ" },
              404
            );
          }

          if (deletedRows[0].slip_key) {
            await deleteFileFromR2(deletedRows[0].slip_key, env);
          }

          return jsonRes({ ok: true, deletedId: id });
        }

        const orderStatusMatch = pathname.match(
          /^\/api\/admin\/orders\/(\d+)\/status$/
        );
        if (orderStatusMatch && method === "PATCH") {
          const id = Number(orderStatusMatch[1]);
          if (!Number.isInteger(id) || id <= 0) {
            return jsonRes(
              { ok: false, error: "รหัสคำสั่งซื้อไม่ถูกต้อง" },
              400
            );
          }
          const body = await request.json().catch(() => ({}));
          const allowed = [
            "paid_or_submitted",
            "verified",
            "shipping",
            "completed",
            "cancelled",
          ];
          if (!allowed.includes(body.status)) {
            return jsonRes(
              { ok: false, error: "สถานะคำสั่งซื้อไม่ถูกต้อง" },
              400
            );
          }

          const rows = await db.sql`
            UPDATE orders SET status = ${body.status} WHERE id = ${id}
            RETURNING id, status, total_amount
          `;
          if (rows.length === 0) {
            return jsonRes({ ok: false, error: "ไม่พบคำสั่งซื้อ" }, 404);
          }
          return jsonRes({ ok: true, order: rows[0] });
        }

        if (pathname === "/api/admin/users" && method === "GET") {
          const rows = await db.sql`
            SELECT id, name, email, role, created_at FROM users ORDER BY id DESC
          `;
          return jsonRes({ ok: true, users: rows });
        }

        const userRoleMatch = pathname.match(
          /^\/api\/admin\/users\/(\d+)\/role$/
        );
        if (userRoleMatch && method === "PATCH") {
          const id = Number(userRoleMatch[1]);
          if (!Number.isInteger(id) || id <= 0) {
            return jsonRes({ ok: false, error: "รหัสผู้ใช้ไม่ถูกต้อง" }, 400);
          }
          const body = await request.json().catch(() => ({}));
          if (!["user", "admin"].includes(body.role)) {
            return jsonRes(
              { ok: false, error: "role ต้องเป็น 'user' หรือ 'admin' เท่านั้น" },
              400
            );
          }
          const rows = await db.sql`
            UPDATE users SET role = ${body.role} WHERE id = ${id}
            RETURNING id, name, email, role, created_at
          `;
          if (rows.length === 0) {
            return jsonRes({ ok: false, error: "ไม่พบผู้ใช้งานนี้" }, 404);
          }
          return jsonRes({ ok: true, user: rows[0] });
        }
      }

      return jsonRes({ ok: false, error: "Not found" }, 404);
    } catch (err) {
      console.error("Worker error:", err);
      return jsonRes({ ok: false, error: err.message }, 500);
    } finally {
      if (db?.sql) {
        try {
          await db.sql.end({ timeout: 2 });
        } catch {
          // ป้องกัน error ตอนปิด socket ใน local dev
        }
      }
    }
  },
};