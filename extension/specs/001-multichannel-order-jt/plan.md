# Implementation Plan: Multi-Channel Auto-Reply, Order & Exchange Control

**Branch**: `001-multichannel-order-jt` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

## Summary
Evolve `auto-tik` from a single-channel TikTok DOM extension into a modular multi-channel Chrome Extension (Manifest V3, pure ES Modules, no build step) supporting **TikTok Shop Seller Center**, **Meta Business Suite** (`business.facebook.com/latest/inbox/*`), **J&T Express** (`shop.jtexpress.vn/orderTable`), and **Google Sheet** (Apps Script Web App), while keeping the architecture ready for Shopee in a future phase.

## Technical Context
- **Language/Version**: Vanilla JavaScript (ES2022+ Modules), HTML5, CSS3, Chrome Extension Manifest V3
- **Testing**: Node.js >= 20 built-in test runner (`node --test tests/engine.test.mjs` & `node tests/eval-harness.mjs`)
- **Storage**: `chrome.storage.local` (config, KB, consultation scripts, style pairs, J&T short-term cache) + Google Sheet via Apps Script Web App
- **External Integrations**:
  - `https://seller-vn.tiktok.com/*`, `https://seller.tiktok.com/*`, `https://*.tiktokglobalshop.com/*`
  - `https://business.facebook.com/latest/inbox/*`
  - `https://shop.jtexpress.vn/*`
  - Google Apps Script Web App (`https://script.google.com/macros/s/*/exec`)
  - Google Gemini API (`https://generativelanguage.googleapis.com/*`)

## Constitution Check
- [x] Pure ES Modules, no build step (Principle I)
- [x] Pure decision logic in `src/shared/` testable via Node.js (Principle II)
- [x] Channel-isolated adapters & channel-specific policy guard (Principle III)
- [x] Fail-safe Human Handoff on J&T ambiguity/auth error (Principle IV)
- [x] PII masking before Gemini API calls (Principle V)

## Project Structure (Target)

```text
auto-tik/
├── manifest.json                         # Add host_permissions & content_scripts for Meta + J&T
├── docs/
│   └── google-apps-script-template.js    # Copy-paste Apps Script code for user's Google Sheet
├── src/
│   ├── shared/
│   │   ├── constants.js                  # Channel enums, Sheet/J&T/Meta default configs
│   │   ├── storage.js                    # Store Sheet URL, Meta consultation flow, J&T cache
│   │   ├── policy-guard.js               # Channel-aware policy guard (strict TikTok, relaxed Meta)
│   │   ├── sheet-client.js               # [NEW] Apps Script Web App client (checkExisting + appendOrder)
│   │   ├── jt-advisor.js                 # [NEW] J&T status normalization & reply builder
│   │   ├── order-advisor.js              # Enhanced order/exchange state + J&T/Sheet integration hooks
│   │   ├── size-advisor.js               # Enhanced variant (size & color) matching
│   │   └── pipeline.js                   # Multi-channel pure decision pipeline
│   ├── background/
│   │   ├── service-worker.js             # Orchestrate pipeline, Sheet calls, J&T bridge
│   │   └── jt-bridge.js                  # [NEW] Query J&T tab/session + 5-10 min cache
│   ├── content/
│   │   ├── channels/
│   │   │   ├── tiktok-adapter.js         # Refactored from dom-adapter.js + customer PII/variant extraction
│   │   │   ├── meta-adapter.js           # [NEW] Meta Business Suite inbox adapter
│   │   │   └── jt-adapter.js             # [NEW] shop.jtexpress.vn/orderTable lookup adapter
│   │   ├── selectors.js                  # TikTok, Meta, and J&T selector sets
│   │   ├── content.js                    # Unified scan/Copilot/Auto-send loop for TikTok & Meta
│   │   └── content.css                   # Floating button & toast styles
│   └── sidepanel/
│       ├── sidepanel.html                # Add Google Sheet, Meta Consultation Flow, J&T status UI
│       ├── sidepanel.css
│       └── sidepanel.js
└── tests/
    ├── engine.test.mjs                   # Unit tests for Sheet, J&T advisor, Meta/TikTok policy & pipeline
    └── eval-harness.mjs                  # End-to-end scenario evaluation
```

## Phased Delivery
1. **Milestone 1 — Multi-Channel Foundation, Google Sheet & TikTok Enhancement**
2. **Milestone 2 — J&T Express (`shop.jtexpress.vn/orderTable`) Lookup & Handoff**
3. **Milestone 3 — Meta Business Suite (`business.facebook.com/latest/inbox`) & Consultation Flow**
