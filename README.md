# AutoSocial

AI-first customer support, order capture, and review operations for **TikTok Shop**, **Meta Business Suite**, and **J&T Express** — paired with **DreamTearsHub**, a Next.js operations dashboard and knowledge store.

```bash
git clone https://github.com/Duc-nam-enzo1203/auto-social.git
```

Load `extension/` in Chrome (`chrome://extensions` → **Developer mode** → **Load unpacked**), then start the dashboard in `dreamtearshub/`:

```bash
cd dreamtearshub
npm install && npm run setup
npm run dev
```

No build step is required for the Chrome Extension (**Manifest V3**). Production runs at `dreamtearshub.online` (`180.93.115.16`).

| Component | Role | Stack |
|---|---|---|
| **AutoSocial Extension** | Multi-channel chat copilot & auto-reply, order capture, J&T tracking, 1–2★ review outreach & screenshot capture | Chrome MV3, Vanilla ES Modules, Gemini API, Apps Script |
| **DreamTearsHub** | Unified `.md` AI knowledge editor, external orders, KOC & customer CRM, product catalog, negative review reports | Next.js 16, React 19, Prisma, SQLite |

## Why

Rule-only chatbots break as soon as a customer asks two things at once (*"my shirt is torn, can I exchange size or do I need a refund?"*) or misremembers what they ordered (*"I bought M why did you send S"* when the order says S). Hardcoded keyword matching fires too early and answers the wrong question.

AutoSocial flips the model to **AI-first with deterministic guardrails**:

- **Deterministic where accuracy is non-negotiable.** J&T tracking, Google Sheet order deduplication, >15-day / already-refunded order eligibility checks, channel policy filtering (blocking phone numbers/addresses/off-platform terms on TikTok), and exact size-chart lookups.
- **Gemini AI for everything nuanced.** Compound after-sales questions, wrong-size claims, multi-turn exchange context, and Vision tag verification route to Gemini with a structured Decision Tree, the active product card separated from the general catalog, the order card, and up to 35 turns of chat history.
- **One `.md` file as the source of truth.** Prompt context, channel policies, handoff keywords, keyword rules, offline KB, and order formatting rules live in a single editable Markdown document on `/ai-knowledge` and sync to every extension instance.

## How it works

Every incoming customer message passes through `extension/src/shared/pipeline.js` in priority order:

| Stage | Module | Behavior |
|---|---|---|
| **0.1 Order Capture** | `sheet-client.js` | Extracts phone/address/items from Meta inbox chats and appends deduplicated external orders to Google Sheets |
| **1.0 – 1.3 Handoff & Exchange** | `pipeline.js`, `order-advisor.js` | Handles multi-turn exchange follow-ups (Vision tag check, order ID/eligibility >15d/refund check, 1-1 exchange confirmation) and escalates media-only, 1-star/complaint, or missing-item messages |
| **1.5 – 1.8 Advisors** | `size-advisor.js`, `jt-advisor.js` | Matches height/weight against the tagged product's size chart; queries J&T tracking and TikTok order status *(yields to Gemini on multi-topic queries)* |
| **2.0 – 2.5 Rules & Offline KB** | `rules-engine.js`, `local-kb.js` | Runs enabled keyword rules and high-confidence (`>= 0.88`) KB matches *(yields to Gemini on compound after-sales or wrong-size claims)* |
| **3.0 Gemini AI** | `gemini-client.js` | Synthesizes a full reply using the Decision Tree prompt, active product/order context, 35 recent messages, and customer images; returns `{ shouldHandoff, shouldStar, confidence, reply }` |
| **Post-Guard** | `policy-guard.js` | Strips prohibited off-platform terms on TikTok before filling or sending |

## Two modules, one workflow

**In the browser (`extension/`).** Runs inside TikTok Shop Seller Center, Meta Business Suite, and J&T Express. Operates in **Copilot** mode (fills the reply box for staff review) or **Auto** mode, automatically stars TikTok conversations when an exchange is confirmed, and automates 1–2 star review outreach + screenshot archiving to Google Drive / Sheets.

**In the dashboard (`dreamtearshub/`).** Serves as the central control plane and REST API (`/api/autosocial/sync`, `/api/products`, `/api/orders/check-and-create`, `/api/reply-logs`). Admins edit all AI instructions and rules in a single `.md` file at `/ai-knowledge`, track external orders, manage KOCs, and review daily negative-review reports at `/orders/reviews`.

<details>
<summary><b>Repository structure</b></summary>

```text
auto-social/
├── docs/
│   └── autosocial-ai-config-mau.md   # Reference AI-first 1-file Markdown config
├── dreamtearshub/                    # Next.js 16 + Prisma + SQLite dashboard
│   ├── prisma/schema.prisma
│   └── src/
│       ├── app/(app)/ai-knowledge/   # Single-file .md editor & rule/KB management
│       ├── app/(app)/orders/         # External orders, quick orders & review reports
│       ├── app/api/                  # Extension sync, products, orders & logs APIs
│       └── lib/                      # AI config, Markdown serializer, Apps Script client
└── extension/                        # Chrome Extension (Manifest V3)
    ├── manifest.json
    ├── docs/                         # Google Apps Script templates (Orders & Reviews)
    ├── src/
    │   ├── background/               # Service worker, tab bridges (J&T, Order Detail, Reviews)
    │   ├── content/                  # TikTok, Meta & J&T DOM adapters + scanner
    │   ├── shared/                   # Pipeline, Gemini client, advisors, policy guard, sheets
    │   └── sidepanel/                # 3-tab Side Panel + AI Playground
    └── tests/
        ├── engine.test.mjs           # 25 unit tests (Node test runner)
        └── eval-harness.mjs          # 44 end-to-end conversation eval scenarios
```

</details>

## Verification

Requires Node.js 20+ (Node 22 recommended):

```bash
# Extension unit tests & conversation eval harness
node extension/tests/engine.test.mjs
node extension/tests/eval-harness.mjs

# Dashboard type check
cd dreamtearshub && npx tsc --noEmit
```

See [extension/README.md](extension/README.md) for Chrome extension details and [dreamtearshub/README.md](dreamtearshub/README.md) for dashboard deployment and environment configuration.
