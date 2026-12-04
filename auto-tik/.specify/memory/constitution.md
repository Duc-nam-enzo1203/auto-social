# Auto-Chat-Store (Multi-Channel Extension) Constitution

## Core Principles

### I. Manifest V3 Pure ES Modules (No Build Step)
The extension MUST remain pure JavaScript (ES Modules) compatible with Chrome Extension Manifest V3 so it can be loaded unpacked directly into Chrome without a bundler/transpiler. All dependencies must be zero-runtime-build or standard browser/extension APIs.

### II. Pure Decision Pipeline Separation
All business decision logic (order status interpretation, exchange flow state, J&T status translation, size/variant matching, keyword rules, local KB search, policy guard) MUST live in `src/shared/` as pure, DOM-free functions. Content scripts and background service workers act only as adapters and orchestrators.

### III. Channel Isolation & Policy Compliance
Each sales channel (`TikTok Shop`, `Meta Business Suite`, and future `Shopee`) MUST have its own isolated DOM adapter and channel-specific `policy-guard.js` rules:
- **TikTok Shop:** Never ask for or send raw phone numbers, addresses, emails, or external links in chat; extract customer phone/address/ID from Seller Center order details only.
- **Meta Business Suite:** Allowed to ask for phone number and address directly in chat for new orders and exchange orders.

### IV. Fail-Safe Human Handoff (Never Guess)
Whenever deterministic verification fails or is ambiguous, the pipeline MUST trigger **Human Handoff** (red alert + badge) instead of guessing or fabricating an answer. Mandatory handoff triggers include:
- J&T Express session expired / unauthenticated / network error.
- Multiple active J&T orders matching the same phone number without a disambiguating order ID.
- Customer complaints, 1-star threats, missing combo items, or unprompted media-only messages.

### V. PII Masking & Data Minimization
Customer PII (phone numbers, addresses, citizen IDs, emails) MUST be masked before being sent to external LLM APIs (Google Gemini). Raw PII is only transmitted to the shop's configured Google Sheet (Apps Script Web App) or queried against the shop's authenticated J&T Express session (`shop.jtexpress.vn`).

## Security & Integration Constraints
- **Google Sheet Integration:** Uses a user-configured Google Apps Script Web App URL (HTTPS) for append-only order/exchange logging and duplicate-check lookups.
- **J&T Express Integration:** Uses the user's existing authenticated Chrome session on `https://shop.jtexpress.vn/orderTable` via background/content bridge with short-lived caching (5–10 minutes) to prevent request spamming.
- **Operating Modes:** Both TikTok Shop and Meta Business Suite MUST support **Copilot** (recommended default) and **Auto-send** with DOM-stability checks before sending.

## Quality & Testing Gates
- Every change to `src/shared/` MUST be accompanied by unit tests in `tests/engine.test.mjs` and scenario checks in `tests/eval-harness.mjs` (Node.js >= 20 built-in test runner).
- All DOM adapters (`tiktok-adapter.js`, `meta-adapter.js`, `jt-adapter.js`) MUST handle missing/changed selectors gracefully without throwing uncaught exceptions.

## Governance
- This constitution supersedes ad-hoc shortcuts. Any new channel (e.g., Shopee) or external integration MUST comply with Principles I–V.
- Amendments require updating this file and bumping the version below.

**Version**: 1.0.0 | **Ratified**: 2026-12-04 | **Last Amended**: 2026-12-04
