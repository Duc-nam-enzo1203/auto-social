import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');
mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = join(DATA_DIR, 'store.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT DEFAULT '',
    colors TEXT DEFAULT '',
    sizes TEXT DEFAULT '',
    price INTEGER DEFAULT 0,
    stock INTEGER DEFAULT 0,
    image_url TEXT DEFAULT '',
    size_chart_url TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL DEFAULT 'TikTok',
    order_type TEXT NOT NULL DEFAULT 'Đơn đổi',
    customer_id TEXT DEFAULT '',
    customer_name TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    address TEXT DEFAULT '',
    platform_order_id TEXT DEFAULT '',
    jt_tracking_id TEXT DEFAULT '',
    jt_status TEXT DEFAULT '',
    item_spec TEXT DEFAULT '',
    note TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Chờ xử lý',
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
  CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
  CREATE INDEX IF NOT EXISTS idx_orders_platform ON orders(platform_order_id);

  CREATE TABLE IF NOT EXISTS workspace_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS reply_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL DEFAULT 'TikTok',
    conversation_id TEXT DEFAULT '',
    customer_name TEXT DEFAULT '',
    reply_type TEXT NOT NULL DEFAULT 'auto_reply',
    source TEXT DEFAULT '',
    customer_message TEXT DEFAULT '',
    reply_text TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_reply_logs_channel ON reply_logs(channel);
  CREATE INDEX IF NOT EXISTS idx_reply_logs_created ON reply_logs(created_at);
`);

// Migrate existing DBs if image_url / size_chart_url columns are missing
const prodCols = db.prepare("PRAGMA table_info(products)").all().map((c) => c.name);
if (!prodCols.includes('image_url')) {
  db.exec("ALTER TABLE products ADD COLUMN image_url TEXT DEFAULT ''");
}
if (!prodCols.includes('size_chart_url')) {
  db.exec("ALTER TABLE products ADD COLUMN size_chart_url TEXT DEFAULT ''");
}

// Seed default config & Dream Tears catalog if empty
const existingKey = db.prepare("SELECT value FROM workspace_config WHERE key = 'apiKey'").get();
if (!existingKey) {
  db.prepare("INSERT INTO workspace_config (key, value) VALUES ('apiKey', ?)").run('acs_local_2026_secret');
}

const productCount = db.prepare('SELECT COUNT(*) AS cnt FROM products').get().cnt;
if (productCount === 0) {
  const seedProducts = [
    ['DT-TSHIRT', 'Áo T-Shirt Dream Tears (Regular)', 'Áo thun', 'Đen, Trắng, Xám', 'S, M, L, XL', 250000, 120],
    ['DT-LONGTEE', 'Áo Long Tee Dream Tears', 'Áo tay dài', 'Đen, Trắng', 'S, M, L, XL', 290000, 80],
    ['DT-SWEATER', 'Áo Sweater Beyond Reality', 'Áo nỉ', 'Đen, Kem', 'M, L, XL', 390000, 65],
    ['DT-HOODIE', 'Áo Hoodie Dream Tears', 'Áo khoác nỉ', 'Đen, Xám tiêu', 'M, L, XL', 450000, 50],
    ['DT-CARGO', 'Quần Dài Cargo Dream Tears', 'Quần dài', 'Đen, Rêu', 'S, M, L, XL', 380000, 75],
    ['DT-SHORT', 'Quần Short Gió Dream Tears', 'Quần short', 'Đen, Xám', 'S, M, L, XL', 220000, 95],
    ['DT-QUANNI', 'Quần Nỉ Dream Tears', 'Quần dài', 'Đen, Xám', 'M, L, XL', 340000, 60],
  ];
  const insert = db.prepare(
    'INSERT INTO products (sku, name, category, colors, sizes, price, stock) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const row of seedProducts) {
    insert.run(...row);
  }
}

export function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

export function getApiKey() {
  const row = db.prepare("SELECT value FROM workspace_config WHERE key = 'apiKey'").get();
  return row ? row.value : 'acs_local_2026_secret';
}
