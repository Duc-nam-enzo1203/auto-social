import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, getApiKey, normalizePhone } from './db.js';
import { importTikTokProductsBuffer } from './tiktok-xlsx-importer.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '..', 'public');
const PORT = Number(process.env.PORT || 3789);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-api-key',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function isSameOriginAdmin(req) {
  const referer = String(req.headers.referer || '');
  const origin = String(req.headers.origin || '');
  return (
    referer.startsWith(`http://localhost:${PORT}`) ||
    referer.startsWith(`http://127.0.0.1:${PORT}`) ||
    origin.startsWith(`http://localhost:${PORT}`) ||
    origin.startsWith(`http://127.0.0.1:${PORT}`)
  );
}

function isAuthorized(req) {
  if (isSameOriginAdmin(req)) return true;
  const provided = String(req.headers['x-api-key'] || '').trim();
  const expected = getApiKey();
  return !expected || provided === expected;
}

function findExistingOpenOrder({ customerId = '', phone = '', platformOrderId = '' }) {
  const normPhone = normalizePhone(phone);
  const cleanCustomerId = String(customerId || '').trim();
  const cleanOrderId = String(platformOrderId || '').trim();

  const rows = db
    .prepare("SELECT * FROM orders WHERE status NOT IN ('Hoàn tất', 'Đã hủy') ORDER BY id DESC")
    .all();

  for (const row of rows) {
    const matchOrder = cleanOrderId && row.platform_order_id && cleanOrderId === row.platform_order_id;
    const matchCustomer = cleanCustomerId && row.customer_id && cleanCustomerId === row.customer_id;
    const matchPhone = normPhone && normalizePhone(row.phone) === normPhone;
    if (matchOrder || matchCustomer || matchPhone) {
      return row;
    }
  }
  return null;
}

export function createAppServer() {
  return createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-api-key',
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://localhost:${PORT}`);
    const pathname = url.pathname;

    // API Routes
    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/health' && req.method === 'GET') {
        const provided = String(req.headers['x-api-key'] || '').trim();
        if (provided && provided !== getApiKey()) {
          sendJson(res, 401, { ok: false, error: 'Sai API Key' });
          return;
        }
        const productsCount = db.prepare('SELECT COUNT(*) AS cnt FROM products').get().cnt;
        const ordersCount = db.prepare('SELECT COUNT(*) AS cnt FROM orders').get().cnt;
        const replyLogsCount = db.prepare('SELECT COUNT(*) AS cnt FROM reply_logs').get().cnt;
        sendJson(res, 200, { ok: true, productsCount, ordersCount, replyLogsCount });
        return;
      }

      if (!isAuthorized(req)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized: thiếu hoặc sai x-api-key' });
        return;
      }

      try {
        // PRODUCTS
        if (pathname === '/api/products' && req.method === 'GET') {
          const q = (url.searchParams.get('q') || '').trim().toLowerCase();
          const rows = q
            ? db
                .prepare(
                  'SELECT * FROM products WHERE LOWER(name) LIKE ? OR LOWER(sku) LIKE ? OR LOWER(colors) LIKE ? ORDER BY id DESC'
                )
                .all(`%${q}%`, `%${q}%`, `%${q}%`)
            : db.prepare('SELECT * FROM products ORDER BY id DESC').all();
          sendJson(res, 200, { ok: true, products: rows });
          return;
        }

        if (pathname === '/api/products' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const sku = String(body.sku || '').trim();
          const name = String(body.name || '').trim();
          if (!sku || !name) {
            sendJson(res, 400, { ok: false, error: 'Thiếu SKU hoặc Tên sản phẩm' });
            return;
          }
          db.prepare(
            `INSERT INTO products (sku, name, category, colors, sizes, price, stock)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(sku) DO UPDATE SET
               name = excluded.name,
               category = excluded.category,
               colors = excluded.colors,
               sizes = excluded.sizes,
               price = excluded.price,
               stock = excluded.stock,
               updated_at = datetime('now', 'localtime')`
          ).run(
            sku,
            name,
            String(body.category || '').trim(),
            String(body.colors || '').trim(),
            String(body.sizes || '').trim(),
            Number(body.price) || 0,
            Number(body.stock) || 0
          );
          const created = db.prepare('SELECT * FROM products WHERE sku = ?').get(sku);
          sendJson(res, 201, { ok: true, product: created });
          return;
        }

        if (pathname === '/api/products/import-tiktok' && req.method === 'POST') {
          const body = await readJsonBody(req, 15 * 1024 * 1024);
          const b64 = String(body.fileBase64 || '').trim();
          if (!b64) {
            sendJson(res, 400, { ok: false, error: 'Thiếu dữ liệu file Excel (fileBase64)' });
            return;
          }
          const buffer = Buffer.from(b64, 'base64');
          const result = importTikTokProductsBuffer(buffer, {
            replaceDemoSeed: body.replaceDemoSeed !== false,
          });
          sendJson(res, 200, { ok: true, ...result });
          return;
        }

        const productIdMatch = pathname.match(/^\/api\/products\/(\d+)$/);
        if (productIdMatch) {
          const id = Number(productIdMatch[1]);
          if (req.method === 'PUT') {
            const body = await readJsonBody(req);
            db.prepare(
              `UPDATE products
               SET sku = ?, name = ?, category = ?, colors = ?, sizes = ?, price = ?, stock = ?, updated_at = datetime('now', 'localtime')
               WHERE id = ?`
            ).run(
              String(body.sku || '').trim(),
              String(body.name || '').trim(),
              String(body.category || '').trim(),
              String(body.colors || '').trim(),
              String(body.sizes || '').trim(),
              Number(body.price) || 0,
              Number(body.stock) || 0,
              id
            );
            const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
            sendJson(res, 200, { ok: true, product: updated });
            return;
          }
          if (req.method === 'DELETE') {
            db.prepare('DELETE FROM products WHERE id = ?').run(id);
            sendJson(res, 200, { ok: true });
            return;
          }
        }

        // ORDERS
        if (pathname === '/api/orders' && req.method === 'GET') {
          const channel = (url.searchParams.get('channel') || '').trim();
          const status = (url.searchParams.get('status') || '').trim();
          const q = (url.searchParams.get('q') || '').trim().toLowerCase();

          let rows = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 500').all();
          if (channel) rows = rows.filter((r) => r.channel === channel);
          if (status) rows = rows.filter((r) => r.status === status);
          if (q) {
            rows = rows.filter(
              (r) =>
                (r.customer_name || '').toLowerCase().includes(q) ||
                (r.phone || '').includes(q) ||
                (r.platform_order_id || '').includes(q) ||
                (r.jt_tracking_id || '').toLowerCase().includes(q) ||
                (r.item_spec || '').toLowerCase().includes(q)
            );
          }
          sendJson(res, 200, { ok: true, orders: rows });
          return;
        }

        if (pathname === '/api/orders/lookup' && req.method === 'GET') {
          const existing = findExistingOpenOrder({
            customerId: url.searchParams.get('customerId') || '',
            phone: url.searchParams.get('phone') || '',
            platformOrderId: url.searchParams.get('platformOrderId') || '',
          });
          sendJson(res, 200, { ok: true, exists: Boolean(existing), record: existing });
          return;
        }

        if (pathname === '/api/orders/check-and-create' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const existing = findExistingOpenOrder({
            customerId: body.customerId,
            phone: body.phone,
            platformOrderId: body.platformOrderId,
          });
          if (existing && !body.allowDuplicate) {
            sendJson(res, 200, { ok: true, created: false, duplicate: true, record: existing });
            return;
          }

          const info = db
            .prepare(
              `INSERT INTO orders (channel, order_type, customer_id, customer_name, phone, address, platform_order_id, jt_tracking_id, jt_status, item_spec, note, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              body.channel || 'TikTok',
              body.orderType || 'Đơn đổi',
              String(body.customerId || '').trim(),
              String(body.customerName || '').trim(),
              String(body.phone || '').trim(),
              String(body.address || '').trim(),
              String(body.platformOrderId || '').trim(),
              String(body.jtTrackingId || '').trim(),
              String(body.jtStatus || '').trim(),
              String(body.itemSpec || '').trim(),
              String(body.note || '').trim(),
              body.status || 'Chờ xử lý'
            );
          const created = db.prepare('SELECT * FROM orders WHERE id = ?').get(info.lastInsertRowid);
          sendJson(res, 201, { ok: true, created: true, duplicate: false, record: created });
          return;
        }

        const orderIdMatch = pathname.match(/^\/api\/orders\/(\d+)$/);
        if (orderIdMatch) {
          const id = Number(orderIdMatch[1]);
          if (req.method === 'PATCH') {
            const body = await readJsonBody(req);
            const current = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
            if (!current) {
              sendJson(res, 404, { ok: false, error: 'Order not found' });
              return;
            }
            db.prepare(
              `UPDATE orders
               SET status = ?, jt_tracking_id = ?, jt_status = ?, note = ?, updated_at = datetime('now', 'localtime')
               WHERE id = ?`
            ).run(
              body.status ?? current.status,
              body.jt_tracking_id ?? current.jt_tracking_id,
              body.jt_status ?? current.jt_status,
              body.note ?? current.note,
              id
            );
            const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
            sendJson(res, 200, { ok: true, order: updated });
            return;
          }
          if (req.method === 'DELETE') {
            db.prepare('DELETE FROM orders WHERE id = ?').run(id);
            sendJson(res, 200, { ok: true });
            return;
          }
        }

        // REPLY LOGS (TikTok & Meta customer replies)
        if (pathname === '/api/reply-logs' && req.method === 'GET') {
          const channel = (url.searchParams.get('channel') || '').trim();
          const replyType = (url.searchParams.get('type') || '').trim();
          const q = (url.searchParams.get('q') || '').trim().toLowerCase();

          let rows = db.prepare('SELECT * FROM reply_logs ORDER BY id DESC LIMIT 300').all();
          const tiktokCount = rows.filter((r) => r.channel === 'TikTok').length;
          const metaCount = rows.filter((r) => r.channel === 'Meta').length;

          if (channel) rows = rows.filter((r) => r.channel === channel);
          if (replyType) rows = rows.filter((r) => r.reply_type === replyType);
          if (q) {
            rows = rows.filter(
              (r) =>
                (r.customer_name || '').toLowerCase().includes(q) ||
                (r.customer_message || '').toLowerCase().includes(q) ||
                (r.reply_text || '').toLowerCase().includes(q) ||
                (r.source || '').toLowerCase().includes(q)
            );
          }

          sendJson(res, 200, {
            ok: true,
            logs: rows,
            summary: { total: tiktokCount + metaCount, tiktokCount, metaCount },
          });
          return;
        }

        if (pathname === '/api/reply-logs' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const rawCh = String(body.channel || '').toLowerCase();
          const channel = rawCh === 'meta' || rawCh === 'facebook' ? 'Meta' : 'TikTok';
          const info = db
            .prepare(
              `INSERT INTO reply_logs (channel, conversation_id, customer_name, reply_type, source, customer_message, reply_text, reason)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              channel,
              String(body.conversationId || '').trim(),
              String(body.customerName || 'Khách').trim(),
              String(body.type || body.replyType || 'auto_reply').trim(),
              String(body.source || '').trim(),
              String(body.customerMessage || '').trim(),
              String(body.replyText || '').trim(),
              String(body.reason || '').trim()
            );
          const created = db.prepare('SELECT * FROM reply_logs WHERE id = ?').get(info.lastInsertRowid);
          sendJson(res, 201, { ok: true, log: created });
          return;
        }

        // CONFIG
        if (pathname === '/api/config' && req.method === 'GET') {
          const rows = db.prepare('SELECT key, value FROM workspace_config').all();
          const config = Object.fromEntries(rows.map((r) => [r.key, r.value]));
          sendJson(res, 200, { ok: true, config });
          return;
        }

        if (pathname === '/api/config' && req.method === 'PUT') {
          const body = await readJsonBody(req);
          const upsert = db.prepare(
            `INSERT INTO workspace_config (key, value, updated_at) VALUES (?, ?, datetime('now', 'localtime'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now', 'localtime')`
          );
          for (const [k, v] of Object.entries(body || {})) {
            if (v !== undefined && v !== null) {
              upsert.run(k, String(v));
            }
          }
          const rows = db.prepare('SELECT key, value FROM workspace_config').all();
          sendJson(res, 200, { ok: true, config: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
          return;
        }

        sendJson(res, 404, { ok: false, error: 'Not found' });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: String(err?.message || err) });
      }
      return;
    }

    // Static Web Admin UI
    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = join(PUBLIC_DIR, relPath);
    if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(readFileSync(filePath));
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = createAppServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Auto-Chat-Store Backend running at http://localhost:${PORT}`);
  });
}
