# DreamTearsHub (MKT Manager)

Operations dashboard, AI knowledge store, and sync backend for **Dream Tears** — managing KOC campaigns, external orders, product catalogs, negative review reports, and the unified `.md` AI configuration for AutoSocial.

```bash
npm install
npm run setup      # initialize SQLite database, admin account & defaults
npm run dev        # http://localhost:3000
```

First-run admin credentials: `admin` / `admin123` (change immediately under **Account**). Production builds run via `npm run build && npm start`.

| Area | Route | Purpose |
|---|---|---|
| **AI Knowledge** | `/ai-knowledge` | Unified 1-file `.md` editor (`# 1`–`# 7`) + sectioned UI for prompts, handoff keywords, rules, offline KB & order format rules |
| **External Orders** | `/orders/external` | Bulk order management, quick order creation, and Google Apps Script sync |
| **Negative Reviews** | `/orders/reviews` | Daily 1–2★ review tracking synced with Extension review outreach & screenshot reports |
| **Products & KOCs** | `/products`, `/koc` | SKU/size/price catalog (TikTok & external prices), KOC lookup, samples & campaign ROI |
| **Customers** | `/customers` | Customer CRM, loyalty tiers, and occasion/sale notifications |

## How AI sync works

Everything saved on `/ai-knowledge` is stored in SQLite (`Setting` table via `src/lib/ai-config.ts`) and exposed to the AutoSocial Chrome Extension over `/api/autosocial/sync`.

- **Single-file `.md` workflow.** `src/lib/ai-config-markdown.ts` converts the entire `AiConfig` between structured database records and one human-readable Markdown file (`aiConfigToMarkdown` / `markdownToAiConfig`), supporting download, upload, and in-browser editing without JSON escaping. A ready-to-use template lives at `../docs/autosocial-ai-config-mau.md`.
- **Product & order APIs.** `/api/products` feeds live catalog items and size charts into the Extension's prompt context; `/api/orders/check-and-create` handles deduplicated order creation from starred TikTok chats and Meta captures.

## Configuration

Create `.env` from `.env.example` before running `npm run setup`:

| Variable | Description |
|---|---|
| `DATABASE_URL` | SQLite path, default `file:./data/app.db` |
| `AUTH_SECRET` | Random secret (>= 32 chars) for session signing |
| `CRON_SECRET` | Bearer token for `/api/cron/notify` |
| `INSECURE_COOKIE` | Set `1` only when serving HTTP on a local/internal network |
| `TZ` | Set `Asia/Ho_Chi_Minh` for accurate daily order & notification dates |

All persistent state (SQLite database and uploaded KOC avatars) lives inside `data/`.

<details>
<summary><b>API endpoints &amp; scheduled notifications</b></summary>

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /api/health` | API key | Extension connection check & catalog/order counts |
| `GET /api/autosocial/sync` | API key | Pulls `AiConfig`, products & settings into Extension |
| `GET /api/products` | API key | Product catalog lookup & external price sync |
| `POST /api/orders/check-and-create` | API key | Deduplicated external/exchange order creation |
| `POST /api/reply-logs` | API key | Records AI/Copilot reply logs from Extension |
| `GET /api/cron/notify` | `CRON_SECRET` | Triggers daily KOC/customer/holiday notification scan |

Configure your **Google Apps Script Web App URL** and **AutoSocial API Key** at `/settings`.

</details>

<details>
<summary><b>Database &amp; verification commands</b></summary>

```bash
npm run db:migrate   # apply Prisma migrations
npm run db:demo      # optional demo data (marketing users, KOCs, orders)
npm run db:studio    # inspect SQLite database
npx tsc --noEmit     # TypeScript verification
npm run lint         # ESLint check
```

</details>
