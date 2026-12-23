import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.resolve(__dirname, '..', '..', 'store.db');

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    badge TEXT NOT NULL,
    sub TEXT NOT NULL,
    label TEXT NOT NULL,
    cap_color TEXT NOT NULL DEFAULT '#143d66',
    price REAL NOT NULL,
    stock INTEGER NOT NULL DEFAULT 25,
    image_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    shipping_address TEXT NOT NULL,
    total_amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER,
    product_name TEXT NOT NULL,
    unit_price REAL NOT NULL,
    quantity INTEGER NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Safe migration if store.db existed before image_url was added
const productColumns = db
  .prepare('PRAGMA table_info(products)')
  .all() as Array<{ name: string }>;
if (!productColumns.some((col) => col.name === 'image_url')) {
  db.exec('ALTER TABLE products ADD COLUMN image_url TEXT');
}

// Seed default storefront image settings if missing
const upsertDefaultSetting = db.prepare(
  'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)',
);
upsertDefaultSetting.run(
  'hero_image_url',
  '/src/assets/images/hero_shake_trio_1798022971568.jpg',
);
upsertDefaultSetting.run(
  'lab_banner_image_url',
  '/src/assets/images/banner_lab_quality_1798022973462.jpg',
);

// Seed initial protein shake catalog if empty
const productCount = (
  db.prepare('SELECT COUNT(*) AS count FROM products').get() as { count: number }
).count;

if (productCount === 0) {
  const insert = db.prepare(`
    INSERT INTO products (name, badge, sub, label, cap_color, price, stock, image_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const seedProducts: Array<[string, string, string, string, string, number, number, string | null]> = [
    [
      'Double Chocolate',
      '30g Protein',
      'Whey Isolate Recovery',
      'CHOCO',
      '#143d66',
      39,
      40,
      '/src/assets/images/shake_double_chocolate_1798022970833.jpg',
    ],
    [
      'Vanilla Bean',
      '30g Protein',
      'Whey Isolate Recovery',
      'VANILLA',
      '#143d66',
      39,
      35,
      '/src/assets/images/shake_vanilla_bean_1798022971106.jpg',
    ],
    [
      'Salted Caramel',
      'Plant Based',
      'Organic Pea & Almond',
      'PLANT',
      '#2d5a43',
      42,
      28,
      '/src/assets/images/shake_salted_caramel_1798022971106.jpg',
    ],
    [
      'Iced Mocha',
      'Zero Sugar',
      'Whey + 100mg Caffeine',
      'MOCHA',
      '#3b2c25',
      44,
      22,
      '/src/assets/images/shake_iced_mocha_1798022971279.jpg',
    ],
    [
      'Cookies & Cream',
      'Night Blend',
      'Slow-Release Casein',
      'CASEIN',
      '#143d66',
      41,
      18,
      null,
    ],
    [
      'Peanut Butter Cup',
      '42g Mass',
      'High-Calorie Bulking',
      'PRO 42',
      '#5e3e1c',
      49,
      15,
      null,
    ],
  ];

  const seedMany = db.transaction((items: typeof seedProducts) => {
    for (const item of items) {
      insert.run(...item);
    }
  });
  seedMany(seedProducts);
}

export default db;
