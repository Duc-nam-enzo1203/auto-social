import { inflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';

/**
 * Minimal zero-dependency ZIP reader for .xlsx buffers using Central Directory.
 */
function unzipEntries(buffer) {
  const entries = new Map();
  // Find End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('File không phải định dạng .xlsx / ZIP hợp lệ');
  }

  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (buffer.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(ptr + 10);
    const compSize = buffer.readUInt32LE(ptr + 20);
    const nameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localOffset = buffer.readUInt32LE(ptr + 42);
    const fileName = buffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    ptr += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith('/')) continue;
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compData = buffer.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      entries.set(fileName, compData);
    } else if (method === 8) {
      entries.set(fileName, inflateRawSync(compData));
    }
  }
  return entries;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function parseSharedStrings(xmlText) {
  const strings = [];
  const siMatches = xmlText.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g);
  for (const m of siMatches) {
    const tMatches = m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g);
    let combined = '';
    for (const tm of tMatches) {
      combined += decodeXmlEntities(tm[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function parseSheetRows(xmlText, sharedStrings) {
  const rows = [];
  const rowMatches = xmlText.matchAll(/<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g);
  for (const rm of rowMatches) {
    const rowIndex = Number(rm[1]);
    const cells = {};
    const cellMatches = rm[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g);
    for (const cm of cellMatches) {
      const attrs = cm[1];
      const inner = cm[2];
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
      if (!refMatch) continue;
      const col = refMatch[1];
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';

      let val = '';
      const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
      if (vMatch) {
        val = cellType === 's' ? sharedStrings[Number(vMatch[1])] ?? '' : decodeXmlEntities(vMatch[1]);
      } else {
        const isTexts = [...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => decodeXmlEntities(t[1]));
        val = isTexts.join('');
      }
      cells[col] = val.trim();
    }
    rows.push({ rowIndex, cells });
  }
  return rows;
}

function parseVariation(variationValue = '') {
  const raw = String(variationValue || '').trim();
  if (!raw) return { color: '', size: '' };

  let color = '';
  let sizePart = raw;
  if (raw.includes(',')) {
    const parts = raw.split(',');
    color = parts[0].trim();
    sizePart = parts.slice(1).join(',').trim();
  }

  const sizeMatch = sizePart.match(/\b(2XL|XXL|XL|XS|S|M|L|FREESIZE|FREE\s*SIZE)\b/i);
  const size = sizeMatch ? sizeMatch[1].toUpperCase().replace(/\s+/g, '') : sizePart.split('(')[0].trim();
  return { color, size };
}

/**
 * Parses a TikTok Seller Center All_Information .xlsx buffer into aggregated products.
 * @param {Buffer} buffer
 */
export function parseTikTokXlsxProducts(buffer) {
  const entries = unzipEntries(buffer);
  const ssXml = entries.get('xl/sharedStrings.xml');
  const sheet1Xml = entries.get('xl/worksheets/sheet1.xml');
  if (!sheet1Xml) {
    throw new Error('Không tìm thấy sheet1.xml trong file Excel');
  }

  const sharedStrings = ssXml ? parseSharedStrings(ssXml.toString('utf8')) : [];
  const rows = parseSheetRows(sheet1Xml.toString('utf8'), sharedStrings);

  const grouped = new Map();
  let skuRowsCount = 0;

  for (const { rowIndex, cells } of rows) {
    if (rowIndex < 6) continue;
    const productId = cells.A || '';
    const productName = cells.C || '';
    if (!productId || !productName) continue;

    skuRowsCount++;
    const category = (cells.B || '').replace(/\s*\(\d+\)\s*$/, '').trim();
    const price = Math.round(Number(cells.I) || 0);
    const qty = Math.max(0, Math.round(Number(cells.K) || 0));
    const { color, size } = parseVariation(cells.F || '');
    const mainImage = cells.R || '';
    const sizeChart = cells.AA || '';

    if (!grouped.has(productId)) {
      grouped.set(productId, {
        sku: productId,
        name: productName,
        category,
        colors: new Set(),
        sizes: new Set(),
        minPrice: price > 0 ? price : 0,
        stock: 0,
        imageUrl: mainImage,
        sizeChartUrl: sizeChart,
      });
    }

    const entry = grouped.get(productId);
    if (!entry.imageUrl && mainImage) entry.imageUrl = mainImage;
    if (!entry.sizeChartUrl && sizeChart) entry.sizeChartUrl = sizeChart;
    if (color) entry.colors.add(color);
    if (size) entry.sizes.add(size);
    if (price > 0 && (entry.minPrice === 0 || price < entry.minPrice)) {
      entry.minPrice = price;
    }
    entry.stock += qty;
  }

  const products = Array.from(grouped.values()).map((p) => ({
    sku: p.sku,
    name: p.name,
    category: p.category,
    colors: Array.from(p.colors).join(', '),
    sizes: Array.from(p.sizes).join(', '),
    price: p.minPrice,
    stock: p.stock,
    imageUrl: p.imageUrl,
    sizeChartUrl: p.sizeChartUrl,
  }));

  return { skuRowsCount, products };
}

/**
 * Imports parsed TikTok products into SQLite, removing initial DT-* demo seed rows.
 */
export function importTikTokProductsBuffer(buffer, { replaceDemoSeed = true } = {}) {
  const { skuRowsCount, products } = parseTikTokXlsxProducts(buffer);
  if (products.length === 0) {
    throw new Error('Không đọc được sản phẩm nào từ file Excel (kiểm tra đúng mẫu TikTok All Information)');
  }

  db.exec('BEGIN');
  try {
    if (replaceDemoSeed) {
      db.prepare("DELETE FROM products WHERE sku LIKE 'DT-%'").run();
    }
    const upsert = db.prepare(
      `INSERT INTO products (sku, name, category, colors, sizes, price, stock, image_url, size_chart_url, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
       ON CONFLICT(sku) DO UPDATE SET
         name = excluded.name,
         category = excluded.category,
         colors = excluded.colors,
         sizes = excluded.sizes,
         price = excluded.price,
         stock = excluded.stock,
         image_url = excluded.image_url,
         size_chart_url = excluded.size_chart_url,
         updated_at = datetime('now', 'localtime')`
    );
    for (const p of products) {
      upsert.run(p.sku, p.name, p.category, p.colors, p.sizes, p.price, p.stock, p.imageUrl || '', p.sizeChartUrl || '');
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { skuRowsCount, importedCount: products.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Usage: node src/tiktok-xlsx-importer.js <path-to-tiktok-template.xlsx>');
    process.exit(1);
  }
  const buf = readFileSync(filePath);
  const res = importTikTokProductsBuffer(buf);
  console.log(`Imported ${res.importedCount} products (from ${res.skuRowsCount} SKU rows) into SQLite.`);
}
