import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'url';
import db from './src/server/db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Read signing key from environment, falling back to an ephemeral in-memory key.
const JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const ALLOWED_STATUSES = new Set([
  'Pending',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AdminPayload {
  id: number;
  username: string;
}

interface AuthenticatedRequest extends Request {
  admin?: AdminPayload;
}

interface DbAdmin {
  id: number;
  username: string;
  password_hash: string;
}

interface DbProduct {
  id: number;
  name: string;
  badge: string;
  sub: string;
  label: string;
  cap_color: string;
  price: number;
  stock: number;
  image_url: string | null;
  created_at: string;
}

interface DbOrder {
  id: number;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  shipping_address: string;
  total_amount: number;
  status: string;
  created_at: string;
}

app.use(express.json({ limit: '1mb' }));

// Security headers suitable for preview iframe embedding
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function timingSafeTextEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getEnvAdminCredentials(): { username: string; password: string } | null {
  const password = (process.env.ADMIN_PASS || '').trim();
  if (!password) return null;
  const username = (process.env.ADMIN_USER || 'admin').trim() || 'admin';
  return { username, password };
}

function hasDbAdmin(): boolean {
  const row = db.prepare('SELECT COUNT(*) AS count FROM admins').get() as { count: number };
  return row.count > 0;
}

function sanitizeImageUrl(raw: unknown): string | null {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AdminPayload;
    if (!decoded || typeof decoded.username !== 'string') {
      res.status(401).json({ error: 'Invalid or expired session.' });
      return;
    }
    req.admin = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session.' });
  }
}

function parsePositiveInt(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

// ==================== PUBLIC ROUTES ====================

app.get('/api/products', (req, res) => {
  try {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (rawQ) {
      const like = `%${rawQ.slice(0, 80)}%`;
      const rows = db
        .prepare(
          'SELECT * FROM products WHERE name LIKE ? OR sub LIKE ? OR badge LIKE ? OR label LIKE ? ORDER BY id ASC',
        )
        .all(like, like, like, like) as DbProduct[];
      res.json(rows);
      return;
    }
    const rows = db.prepare('SELECT * FROM products ORDER BY id ASC').all() as DbProduct[];
    res.json(rows);
  } catch {
    res.status(500).json({ error: 'Unable to load products.' });
  }
});

app.post('/api/orders', (req, res) => {
  const { customerName, customerEmail, customerPhone, shippingAddress, items } = req.body ?? {};

  const name = typeof customerName === 'string' ? customerName.trim() : '';
  const email = typeof customerEmail === 'string' ? customerEmail.trim() : '';
  const phone = typeof customerPhone === 'string' ? customerPhone.trim() : '';
  const address = typeof shippingAddress === 'string' ? shippingAddress.trim() : '';

  if (name.length < 2 || name.length > 120) {
    res.status(400).json({ error: 'Please enter a valid full name.' });
    return;
  }
  if (!EMAIL_RE.test(email) || email.length > 160) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (phone.length < 6 || phone.length > 40) {
    res.status(400).json({ error: 'Please enter a valid phone number.' });
    return;
  }
  if (address.length < 5 || address.length > 260) {
    res.status(400).json({ error: 'Please enter a complete delivery address.' });
    return;
  }
  if (!Array.isArray(items) || items.length === 0 || items.length > 40) {
    res.status(400).json({ error: 'Your cart is empty.' });
    return;
  }

  // Merge duplicate productIds so stock checks are exact across the entire order
  const merged = new Map<number, number>();
  for (const entry of items) {
    const productId = parsePositiveInt(entry?.productId);
    const qty = parsePositiveInt(entry?.qty);
    if (!productId || !qty || qty > 500) {
      res.status(400).json({ error: 'Invalid item or quantity in cart.' });
      return;
    }
    merged.set(productId, (merged.get(productId) || 0) + qty);
  }

  const getProduct = db.prepare('SELECT * FROM products WHERE id = ?');
  const deductStock = db.prepare(
    'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?',
  );
  const insertOrder = db.prepare(`
    INSERT INTO orders (customer_name, customer_email, customer_phone, shipping_address, total_amount, status)
    VALUES (?, ?, ?, ?, ?, 'Pending')
  `);
  const insertItem = db.prepare(`
    INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity)
    VALUES (?, ?, ?, ?, ?)
  `);

  try {
    const createOrderTx = db.transaction(() => {
      let totalAmount = 0;
      const verifiedItems: Array<{
        productId: number;
        productName: string;
        unitPrice: number;
        quantity: number;
      }> = [];

      for (const [productId, qty] of merged.entries()) {
        const product = getProduct.get(productId) as DbProduct | undefined;
        if (!product) {
          throw new Error('One of the shakes in your cart is no longer available.');
        }

        const updated = deductStock.run(qty, product.id, qty);
        if (updated.changes === 0) {
          throw new Error(
            `Only ${product.stock} pack${product.stock === 1 ? '' : 's'} of ${product.name} left in stock.`,
          );
        }

        totalAmount += Number(product.price) * qty;
        verifiedItems.push({
          productId: product.id,
          productName: product.name,
          unitPrice: Number(product.price),
          quantity: qty,
        });
      }

      const roundedTotal = Number(totalAmount.toFixed(2));
      const orderResult = insertOrder.run(name, email, phone, address, roundedTotal);
      const orderId = Number(orderResult.lastInsertRowid);

      for (const item of verifiedItems) {
        insertItem.run(orderId, item.productId, item.productName, item.unitPrice, item.quantity);
      }

      return {
        orderId,
        totalAmount: roundedTotal,
        customerName: name,
        shippingAddress: address,
        items: verifiedItems.map(({ productName, quantity, unitPrice }) => ({
          productName,
          quantity,
          unitPrice,
        })),
      };
    });

    const receipt = createOrderTx();
    res.status(201).json(receipt);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to place order.';
    res.status(400).json({ error: message });
  }
});

// ==================== AUTH ROUTES ====================

app.get('/api/auth/status', (_req, res) => {
  try {
    if (getEnvAdminCredentials()) {
      res.json({ configured: true, mode: 'env' });
      return;
    }
    if (hasDbAdmin()) {
      res.json({ configured: true, mode: 'db' });
      return;
    }
    res.json({ configured: false, mode: 'setup' });
  } catch {
    res.status(500).json({ error: 'Unable to check authentication status.' });
  }
});

// One-time first-run admin setup (locks permanently once claimed or when ADMIN_PASS env is set)
app.post('/api/auth/setup', (req, res) => {
  if (getEnvAdminCredentials()) {
    res.status(403).json({ error: 'Admin account is already configured by environment variables.' });
    return;
  }

  const rawUser = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';

  if (rawUser.length < 3 || rawUser.length > 50 || !/^[a-zA-Z0-9._-]+$/.test(rawUser)) {
    res.status(400).json({
      error: 'Username must be 3–50 characters using letters, numbers, dots, underscores, or hyphens.',
    });
    return;
  }
  if (rawPass.length < 8 || rawPass.length > 128) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  try {
    const hash = bcrypt.hashSync(rawPass, 12);
    const claimTx = db.transaction(() => {
      const count = (
        db.prepare('SELECT COUNT(*) AS count FROM admins').get() as { count: number }
      ).count;
      if (count > 0) {
        return null;
      }
      const info = db
        .prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)')
        .run(rawUser, hash);
      return Number(info.lastInsertRowid);
    });

    const id = claimTx();
    if (id === null) {
      res.status(409).json({ error: 'Admin account has already been claimed. Please sign in.' });
      return;
    }

    const token = jwt.sign({ id, username: rawUser }, JWT_SECRET, { expiresIn: '12h' });
    res.status(201).json({ token, username: rawUser });
  } catch {
    res.status(500).json({ error: 'Unable to create admin account.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  try {
    const envAdmin = getEnvAdminCredentials();
    if (envAdmin) {
      const userOk = timingSafeTextEqual(username, envAdmin.username);
      const passOk = timingSafeTextEqual(password, envAdmin.password);
      if (!userOk || !passOk) {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }
      const token = jwt.sign({ id: 0, username: envAdmin.username }, JWT_SECRET, {
        expiresIn: '12h',
      });
      res.json({ token, username: envAdmin.username });
      return;
    }

    const admin = db
      .prepare('SELECT id, username, password_hash FROM admins WHERE username = ?')
      .get(username) as DbAdmin | undefined;

    if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const token = jwt.sign({ id: admin.id, username: admin.username }, JWT_SECRET, {
      expiresIn: '12h',
    });
    res.json({ token, username: admin.username });
  } catch {
    res.status(500).json({ error: 'Unable to sign in.' });
  }
});

app.get('/api/auth/me', requireAdmin, (req: AuthenticatedRequest, res) => {
  res.json({ username: req.admin?.username });
});

// ==================== ADMIN ROUTES ====================

app.get('/api/admin/stats', requireAdmin, (_req, res) => {
  try {
    const revenue = (
      db
        .prepare("SELECT COALESCE(SUM(total_amount), 0) AS total FROM orders WHERE status != 'Cancelled'")
        .get() as { total: number }
    ).total;
    const totalOrders = (
      db.prepare('SELECT COUNT(*) AS count FROM orders').get() as { count: number }
    ).count;
    const pendingOrders = (
      db.prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'Pending'").get() as {
        count: number;
      }
    ).count;
    const totalProducts = (
      db.prepare('SELECT COUNT(*) AS count FROM products').get() as { count: number }
    ).count;
    const lowStock = (
      db.prepare('SELECT COUNT(*) AS count FROM products WHERE stock <= 10').get() as {
        count: number;
      }
    ).count;

    res.json({
      revenue: Number(Number(revenue).toFixed(2)),
      totalOrders,
      pendingOrders,
      totalProducts,
      lowStock,
    });
  } catch {
    res.status(500).json({ error: 'Unable to load store metrics.' });
  }
});

function validateProductBody(body: Record<string, unknown>, fallbackColor = '#143d66') {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const badge = typeof body?.badge === 'string' ? body.badge.trim() : '';
  const sub = typeof body?.sub === 'string' ? body.sub.trim() : '';
  const label = typeof body?.label === 'string' ? body.label.trim().toUpperCase() : '';
  const rawColor = typeof body?.cap_color === 'string' ? body.cap_color.trim() : fallbackColor;
  const capColor = HEX_COLOR_RE.test(rawColor) ? rawColor : fallbackColor;
  const price = Number(body?.price);
  const stock = Number(body?.stock);
  const imageUrl =
    body?.image_url !== undefined ? sanitizeImageUrl(body.image_url) : undefined;

  if (!name || name.length > 80) {
    return { error: 'Enter a product name (1–80 characters).' };
  }
  if (!badge || badge.length > 40) {
    return { error: 'Enter a short nutrition highlight (1–40 characters).' };
  }
  if (!sub || sub.length > 80) {
    return { error: 'Enter a formula subtitle (1–80 characters).' };
  }
  if (!label || label.length > 12) {
    return { error: 'Enter a short bottle label (1–12 characters).' };
  }
  if (!Number.isFinite(price) || price <= 0 || price > 10000) {
    return { error: 'Price must be a positive number.' };
  }
  if (!Number.isInteger(stock) || stock < 0 || stock > 100000) {
    return { error: 'Stock must be a whole number (0 or greater).' };
  }

  return {
    data: {
      name,
      badge,
      sub,
      label,
      cap_color: capColor,
      price: Number(price.toFixed(2)),
      stock,
      image_url: imageUrl,
    },
  };
}

app.post('/api/admin/products', requireAdmin, (req, res) => {
  const parsed = validateProductBody(req.body ?? {});
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const d = parsed.data;
  try {
    const info = db
      .prepare(`
        INSERT INTO products (name, badge, sub, label, cap_color, price, stock, image_url)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(d.name, d.badge, d.sub, d.label, d.cap_color, d.price, d.stock, d.image_url ?? null);

    const created = db
      .prepare('SELECT * FROM products WHERE id = ?')
      .get(info.lastInsertRowid) as DbProduct;
    res.status(201).json(created);
  } catch {
    res.status(500).json({ error: 'Unable to create product.' });
  }
});

app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }

  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as
    | DbProduct
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const parsed = validateProductBody(req.body ?? {}, existing.cap_color);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const d = parsed.data;
  const nextImageUrl = d.image_url === undefined ? existing.image_url : d.image_url;

  try {
    db.prepare(`
      UPDATE products
      SET name = ?, badge = ?, sub = ?, label = ?, cap_color = ?, price = ?, stock = ?, image_url = ?
      WHERE id = ?
    `).run(d.name, d.badge, d.sub, d.label, d.cap_color, d.price, d.stock, nextImageUrl, id);

    const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as DbProduct;
    res.json(updated);
  } catch {
    res.status(500).json({ error: 'Unable to update product.' });
  }
});

app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }

  try {
    const result = db.prepare('DELETE FROM products WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete product.' });
  }
});

app.get('/api/admin/orders', requireAdmin, (_req, res) => {
  try {
    const orders = db
      .prepare('SELECT * FROM orders ORDER BY created_at DESC, id DESC')
      .all() as DbOrder[];
    const getItems = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');

    const hydrated = orders.map((order) => ({
      ...order,
      items: getItems.all(order.id),
    }));
    res.json(hydrated);
  } catch {
    res.status(500).json({ error: 'Unable to load orders.' });
  }
});

app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid order ID.' });
    return;
  }

  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  if (!ALLOWED_STATUSES.has(status)) {
    res.status(400).json({ error: 'Invalid order status.' });
    return;
  }

  try {
    const result = db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ updated: true, status });
  } catch {
    res.status(500).json({ error: 'Unable to update order status.' });
  }
});

// ==================== VITE / STATIC SERVING ====================

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RushModa server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
