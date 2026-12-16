import express from "express";
import cors from "cors";
import pg from "pg";
import dotenv from "dotenv";
import multer from "multer";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import sharp from "sharp";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

dotenv.config();

if (!process.env.AIVEN_DATABASE_URL) {
  console.error("Missing AIVEN_DATABASE_URL in .env");
  process.exit(1);
}

const app = express();
const PORT = process.env.LOCAL_API_PORT || 8787;
const STORAGE_MODE = process.env.LOCAL_STORAGE_MODE || "local";

app.use(cors());
app.use(express.json());

// โฟลเดอร์เก็บไฟล์ชั่วคราวในเครื่องช่วงพัฒนา
const localUploadDir = path.resolve("./server/uploads");
if (!fs.existsSync(localUploadDir)) {
  fs.mkdirSync(localUploadDir, { recursive: true });
}
app.use("/uploads", express.static(localUploadDir));

// เชื่อมต่อ Aiven PostgreSQL
const pool = new pg.Pool({
  connectionString: process.env.AIVEN_DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

// เตรียม S3 Client สำหรับ Cloudflare R2
const r2Client =
  process.env.R2_ACCOUNT_ID &&
  process.env.R2_ACCESS_KEY_ID &&
  process.env.R2_SECRET_ACCESS_KEY
    ? new S3Client({
        region: "auto",
        endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
        },
      })
    : null;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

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

// สร้างหรืออัปเกรดบัญชี admin เริ่มต้นจาก .env (ถ้ามีการตั้งค่าไว้)
async function ensureSeedAdmin() {
  const seedEmail = String(process.env.ADMIN_SEED_EMAIL || "")
    .trim()
    .toLowerCase();
  const seedPassword = String(process.env.ADMIN_SEED_PASSWORD || "");
  const seedName = String(process.env.ADMIN_SEED_NAME || "Admin").trim();

  if (!seedEmail || seedPassword.length < 6) return;

  const existing = await pool.query(
    "SELECT id, role FROM users WHERE email = $1",
    [seedEmail]
  );

  if (existing.rows.length === 0) {
    const passwordHash = hashPassword(seedPassword);
    await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin')`,
      [seedName, seedEmail, passwordHash]
    );
    console.log(`Seeded admin account: ${seedEmail}`);
  } else if (existing.rows[0].role !== "admin") {
    await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [
      existing.rows[0].id,
    ]);
    console.log(`Promoted existing user to admin: ${seedEmail}`);
  }
}

// Middleware ตรวจสอบสิทธิ์ Admin จากตาราง users ใน Aiven
async function requireAdmin(req, res, next) {
  try {
    const adminEmail = String(req.headers["x-admin-email"] || "")
      .trim()
      .toLowerCase();

    if (!adminEmail) {
      return res.status(401).json({
        ok: false,
        error: "กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลระบบ (Admin)",
      });
    }

    const result = await pool.query(
      "SELECT id, name, email, role FROM users WHERE email = $1",
      [adminEmail]
    );
    const adminUser = result.rows[0];

    if (!adminUser || adminUser.role !== "admin") {
      return res.status(403).json({
        ok: false,
        error: "บัญชีนี้ไม่มีสิทธิ์เข้าถึงส่วนผู้ดูแลระบบ",
      });
    }

    req.adminUser = adminUser;
    next();
  } catch (err) {
    console.error("requireAdmin error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

// Health check
app.get("/api/health", async (req, res) => {
  try {
    const result = await pool.query("SELECT NOW() AS server_time");
    res.json({
      ok: true,
      mode: "local-api",
      storageMode: STORAGE_MODE,
      port: Number(PORT),
      serverTime: result.rows[0].server_time,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ดึงรายการสินค้าทั้งหมดจาก Aiven
app.get("/api/products", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, category, price, tag, image_url, created_at, updated_at FROM products ORDER BY id DESC"
    );
    res.json({
      ok: true,
      products: result.rows,
    });
  } catch (err) {
    console.error("GET /api/products error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// เพิ่มสินค้าใหม่ลง Aiven
app.post("/api/products", async (req, res) => {
  try {
    const {
      name,
      category = "ทั่วไป",
      price = 0,
      tag = "ใหม่",
      image_url = null,
    } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ ok: false, error: "กรุณาระบุชื่อสินค้า" });
    }

    const numericPrice = Number(price);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      return res.status(400).json({ ok: false, error: "ราคาสินค้าไม่ถูกต้อง" });
    }

    const result = await pool.query(
      `INSERT INTO products (name, category, price, tag, image_url)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, category, price, tag, image_url, created_at, updated_at`,
      [
        String(name).trim(),
        String(category).trim() || "ทั่วไป",
        numericPrice,
        String(tag).trim() || "ใหม่",
        image_url || null,
      ]
    );

    res.status(201).json({
      ok: true,
      product: result.rows[0],
    });
  } catch (err) {
    console.error("POST /api/products error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// แก้ไขข้อมูลสินค้า (Admin)
app.put("/api/admin/products/:id", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, category, price, tag, image_url } = req.body || {};

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "รหัสสินค้าไม่ถูกต้อง" });
    }

    if (!name || !String(name).trim()) {
      return res.status(400).json({ ok: false, error: "กรุณาระบุชื่อสินค้า" });
    }

    const numericPrice = Number(price);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      return res.status(400).json({ ok: false, error: "ราคาสินค้าไม่ถูกต้อง" });
    }

    const result = await pool.query(
      `UPDATE products
       SET name = $1,
           category = $2,
           price = $3,
           tag = $4,
           image_url = $5,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6
       RETURNING id, name, category, price, tag, image_url, created_at, updated_at`,
      [
        String(name).trim(),
        String(category || "ทั่วไป").trim() || "ทั่วไป",
        numericPrice,
        String(tag || "ใหม่").trim() || "ใหม่",
        image_url || null,
        id,
      ]
    );

    if (result.rows.length === 0) {
      return res
        .status(404)
        .json({ ok: false, error: "ไม่พบสินค้าที่ต้องการแก้ไข" });
    }

    res.json({
      ok: true,
      product: result.rows[0],
    });
  } catch (err) {
    console.error("PUT /api/admin/products/:id error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ลบสินค้า (Admin)
app.delete("/api/admin/products/:id", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "รหัสสินค้าไม่ถูกต้อง" });
    }

    const result = await pool.query(
      "DELETE FROM products WHERE id = $1 RETURNING id",
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ ok: false, error: "ไม่พบสินค้าที่ต้องการลบ" });
    }

    res.json({ ok: true, deletedId: id });
  } catch (err) {
    console.error("DELETE /api/admin/products/:id error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// อัปโหลดและบีบอัดรูปภาพ (เก็บในเครื่อง หรือขึ้น Cloudflare R2)
app.post("/api/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, error: "ไม่พบไฟล์ที่อัปโหลด" });
    }

    const originalSize = req.file.size;
    let finalBuffer = req.file.buffer;
    let finalMime = req.file.mimetype;
    let ext =
      path.extname(req.file.originalname || "").toLowerCase() || ".jpg";

    if (
      req.file.mimetype.startsWith("image/") &&
      req.file.mimetype !== "image/gif"
    ) {
      finalBuffer = await sharp(req.file.buffer)
        .rotate()
        .resize({ width: 1200, withoutEnlargement: true })
        .jpeg({ quality: 80, mozjpeg: true })
        .toBuffer();
      finalMime = "image/jpeg";
      ext = ".jpg";
    }

    const fileName = `products/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}${ext}`;

    if (STORAGE_MODE === "r2") {
      if (!r2Client || !process.env.R2_BUCKET_NAME) {
        return res.status(500).json({
          ok: false,
          error: "ยังตั้งค่า Cloudflare R2 ไม่ครบใน .env",
        });
      }

      await r2Client.send(
        new PutObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: fileName,
          Body: finalBuffer,
          ContentType: finalMime,
        })
      );

      const publicBase = (process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");
      const url = publicBase ? `${publicBase}/${fileName}` : fileName;

      return res.json({
        ok: true,
        storage: "cloudflare-r2",
        key: fileName,
        url,
        originalSize,
        compressedSize: finalBuffer.length,
      });
    }

    const safeLocalName = path.basename(fileName);
    const localFilePath = path.join(localUploadDir, safeLocalName);
    fs.writeFileSync(localFilePath, finalBuffer);

    return res.json({
      ok: true,
      storage: "local-disk",
      key: safeLocalName,
      url: `http://localhost:${PORT}/uploads/${safeLocalName}`,
      originalSize,
      compressedSize: finalBuffer.length,
    });
  } catch (err) {
    console.error("POST /api/upload error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// สมัครสมาชิกฝั่ง User
app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const rawPassword = String(password || "");

    if (!cleanName || !cleanEmail || rawPassword.length < 6) {
      return res.status(400).json({
        ok: false,
        error: "กรุณากรอกชื่อ อีเมล และรหัสผ่านอย่างน้อย 6 ตัวอักษร",
      });
    }

    const exists = await pool.query("SELECT id FROM users WHERE email = $1", [
      cleanEmail,
    ]);
    if (exists.rows.length > 0) {
      return res.status(409).json({
        ok: false,
        error: "อีเมลนี้ถูกใช้งานแล้ว",
      });
    }

    const passwordHash = hashPassword(rawPassword);
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'user')
       RETURNING id, name, email, role, created_at`,
      [cleanName, cleanEmail, passwordHash]
    );

    res.status(201).json({
      ok: true,
      user: result.rows[0],
    });
  } catch (err) {
    console.error("POST /api/auth/register error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// เข้าสู่ระบบฝั่ง User / Admin
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || "").trim().toLowerCase();
    const rawPassword = String(password || "");

    if (!cleanEmail || !rawPassword) {
      return res.status(400).json({
        ok: false,
        error: "กรุณากรอกอีเมลและรหัสผ่าน",
      });
    }

    const result = await pool.query(
      "SELECT id, name, email, password_hash, role FROM users WHERE email = $1",
      [cleanEmail]
    );
    const user = result.rows[0];

    if (!user || !verifyPassword(rawPassword, user.password_hash)) {
      return res.status(401).json({
        ok: false,
        error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง",
      });
    }

    res.json({
      ok: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("POST /api/auth/login error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// สร้างคำสั่งซื้อและบันทึกยอดชำระเงินลง Aiven
app.post("/api/orders", async (req, res) => {
  try {
    const {
      user_id = null,
      customer_name,
      phone,
      address,
      payment_method = "promptpay",
      items = [],
    } = req.body || {};

    const cleanName = String(customer_name || "").trim();
    const cleanPhone = String(phone || "").trim();
    const cleanAddress = String(address || "").trim();

    if (!cleanName || !cleanPhone || !cleanAddress) {
      return res.status(400).json({
        ok: false,
        error: "กรุณากรอกชื่อผู้รับ เบอร์โทร และที่อยู่จัดส่งให้ครบถ้วน",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        ok: false,
        error: "ไม่มีสินค้าในตะกร้า",
      });
    }

    const subtotal = items.reduce((sum, item) => {
      const price = Number(item.price || 0);
      const qty = Number(item.qty || 1);
      return sum + price * qty;
    }, 0);
    const shippingFee = subtotal > 0 ? 40 : 0;
    const totalAmount = Number((subtotal + shippingFee).toFixed(2));

    const result = await pool.query(
      `INSERT INTO orders (
        user_id, customer_name, phone, address, payment_method, total_amount, items_json, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'paid_or_submitted')
      RETURNING id, customer_name, phone, address, payment_method, total_amount, items_json, status, created_at`,
      [
        user_id || null,
        cleanName,
        cleanPhone,
        cleanAddress,
        String(payment_method || "promptpay"),
        totalAmount,
        JSON.stringify(items),
      ]
    );

    res.status(201).json({
      ok: true,
      order: result.rows[0],
    });
  } catch (err) {
    console.error("POST /api/orders error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ดูรายการคำสั่งซื้อทั้งหมด (Admin)
app.get("/api/admin/orders", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, user_id, customer_name, phone, address, payment_method, total_amount, items_json, status, created_at
       FROM orders
       ORDER BY id DESC`
    );
    res.json({ ok: true, orders: result.rows });
  } catch (err) {
    console.error("GET /api/admin/orders error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// อัปเดตสถานะคำสั่งซื้อ (Admin)
app.patch("/api/admin/orders/:id/status", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body || {};
    const allowedStatuses = [
      "paid_or_submitted",
      "verified",
      "shipping",
      "completed",
      "cancelled",
    ];

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "รหัสคำสั่งซื้อไม่ถูกต้อง" });
    }

    if (!allowedStatuses.includes(status)) {
      return res
        .status(400)
        .json({ ok: false, error: "สถานะคำสั่งซื้อไม่ถูกต้อง" });
    }

    const result = await pool.query(
      `UPDATE orders
       SET status = $1
       WHERE id = $2
       RETURNING id, status, total_amount`,
      [status, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ ok: false, error: "ไม่พบคำสั่งซื้อ" });
    }

    res.json({ ok: true, order: result.rows[0] });
  } catch (err) {
    console.error("PATCH /api/admin/orders/:id/status error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ดูรายชื่อผู้ใช้งานทั้งหมด (Admin)
app.get("/api/admin/users", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, email, role, created_at FROM users ORDER BY id DESC"
    );
    res.json({ ok: true, users: result.rows });
  } catch (err) {
    console.error("GET /api/admin/users error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ปรับสิทธิ์ผู้ใช้เป็น 'user' หรือ 'admin' (Admin)
app.patch("/api/admin/users/:id/role", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { role } = req.body || {};

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "รหัสผู้ใช้ไม่ถูกต้อง" });
    }

    if (!["user", "admin"].includes(role)) {
      return res.status(400).json({
        ok: false,
        error: "role ต้องเป็น 'user' หรือ 'admin' เท่านั้น",
      });
    }

    const result = await pool.query(
      `UPDATE users
       SET role = $1
       WHERE id = $2
       RETURNING id, name, email, role, created_at`,
      [role, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ ok: false, error: "ไม่พบผู้ใช้งานนี้" });
    }

    res.json({ ok: true, user: result.rows[0] });
  } catch (err) {
    console.error("PATCH /api/admin/users/:id/role error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

ensureSeedAdmin()
  .catch((err) => console.error("ensureSeedAdmin error:", err))
  .finally(() => {
    app.listen(PORT, () => {
      console.log(
        `Local API running at http://localhost:${PORT} (storage: ${STORAGE_MODE})`
      );
    });
  });