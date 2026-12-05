# AutoSocial — Multi-Channel Auto Reply & DreamTearsHub

**AutoSocial** là hệ thống hỗ trợ chăm sóc khách hàng và quản lý đơn hàng đa kênh gồm:
- **`extension/`**: Chrome Extension (**Manifest V3**, không cần build) hoạt động trên **TikTok Shop Seller Center**, **Meta Business Suite** (`business.facebook.com/latest/inbox/*`) và **J&T Express** (`shop.jtexpress.vn`).
- **`dreamtearshub/`**: Hệ thống quản lý chính (Next.js 16 + Prisma + SQLite tại `data/app.db`), bao gồm **Đơn ngoài** (`/orders/external`), KOC, Sản phẩm, Khách hàng, tích hợp đồng bộ **Google Apps Script** và API kết nối trực tiếp với Extension AutoSocial (`http://localhost:3000`).

---

## Cấu trúc thư mục

```text
auto-social/
├── dreamtearshub/                  # Next.js 16 + Prisma + SQLite (http://localhost:3000)
│   ├── data/app.db                 # SQLite database (Sản phẩm, Đơn hàng, KOC, Cài đặt)
│   ├── prisma/schema.prisma        # Prisma schema
│   └── src/
│       ├── app/(app)/orders/       # Quản lý Đơn ngoài, Lên đơn nhanh & đồng bộ Apps Script
│       ├── app/(app)/settings/     # Cài đặt Apps Script URL & AutoSocial API Key
│       ├── app/api/                # REST API cho Extension AutoSocial (/api/health, /api/products, /api/orders/check-and-create, /api/reply-logs)
│       └── lib/apps-script.ts      # Client đồng bộ Google Apps Script
└── extension/
    ├── manifest.json               # Chrome Extension Manifest V3
    ├── src/
    │   ├── background/             # Service worker & bridges (J&T, TikTok Order Detail)
    │   ├── content/                # DOM adapters (TikTok, Meta, J&T) & scanner
    │   ├── shared/                 # Pipeline, Rules, Local KB, Size/Order/J&T Advisors, Policy Guard, Gemini
    │   └── sidepanel/              # Giao diện Side Panel 3 tab
    └── tests/
        ├── engine.test.mjs         # Unit tests
        └── eval-harness.mjs        # Bộ đánh giá kịch bản hội thoại
```

---

## Khởi chạy & Cài đặt

### 1. Chạy DreamTearsHub (`http://localhost:3000`)
```bash
cd dreamtearshub
# Hoặc chạy file run-dev.bat
node node_modules/next/dist/bin/next dev -p 3000
```
Mở `http://localhost:3000/settings` để cấu hình **Google Apps Script Web App URL** và **AutoSocial Extension API Key**.

### 2. Cài đặt Chrome Extension
1. Mở Chrome tại `chrome://extensions/` và bật **Developer mode**.
2. Chọn **Load unpacked** → trỏ tới thư mục `extension/`.
3. Mở Side Panel để cấu hình Rules, Tài liệu, Gemini API Key, Google Sheets hoặc Backend URL (`http://localhost:3000`).

---

## Kiểm thử

```bash
# Extension unit tests & eval harness
node --test extension/tests/engine.test.mjs
node extension/tests/eval-harness.mjs
```
