# AutoSocial Extension

Chrome Extension (**Manifest V3**) for **TikTok Shop Seller Center**, **Meta Business Suite**, and **J&T Express** — combining AI-first Gemini replies, deterministic order/size guardrails, Google Sheets order sync, and 1–2★ review outreach.

Load directly in Chrome with zero build step:

1. Open `chrome://extensions/` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.
3. Open the Side Panel to connect **Gemini API Key**, **DreamTearsHub Backend URL**, and **Google Apps Script URLs**.

| Channel / Surface | Capabilities |
|---|---|
| **TikTok Shop Chat** | Copilot & Auto-send replies, active product card & order card parsing, auto-starring on exchange confirmations, policy guard, starred-chat batch order creation |
| **Meta Business Suite** | AI consultation & 4-step closing flow, automatic product photo / size-chart attachment, external order capture to Google Sheets & DreamTearsHub |
| **J&T Express** | Live tracking lookup by phone or order ID for exchange and external orders |
| **TikTok Reviews & Orders** | Pending 1–2★ review outreach from Sheet, automatic review screenshot capture & Drive/Sheet Note upload, 24h no-reply tracking |

## How the decision pipeline works

Every conversation runs through `src/shared/pipeline.js` before any message is filled or sent:

1. **Pre-checks & Handoff.** Captures Meta orders (`syncOrderToSheet`), manages multi-turn size exchanges (`evaluateExchangeFollowup` with Gemini Vision tag verification and >15-day / refund eligibility guards), and escalates media-only, 1-star, or missing-item messages.
2. **Deterministic Advisors.** Runs `size-advisor.js` (locked to the tagged product's size chart, max 85kg), `jt-advisor.js`, and `order-advisor.js`. Multi-topic messages automatically bypass rigid single-topic advisors when Gemini is active.
3. **Rules & Offline KB.** Evaluates synced keyword rules (`rules-engine.js`) and high-confidence KB docs (`local-kb.js`). Compound after-sales queries (e.g., defect + size exchange + refund) and wrong-size claims (`"mua size m mà gửi s"`) yield straight to Gemini AI.
4. **Gemini AI + Policy Guard.** `gemini-client.js` sends the Decision Tree system prompt, prioritized tagged product vs. catalog reference, order details, 35 turns of history, customer images, and tone profile (`style-learner.js`). Returns `{ shouldHandoff, shouldStar, confidence, reply }`, which `policy-guard.js` validates before output.

<details>
<summary><b>Extension structure</b></summary>

```text
extension/
├── manifest.json
├── docs/
│   ├── google-apps-script-template.js          # Apps Script for Orders Sheet
│   └── google-apps-script-reviews-template.js  # Apps Script for Reviews + Drive upload
├── src/
│   ├── background/service-worker.js            # Sync, Gemini calls, J&T/Order/Review bridges
│   ├── content/
│   │   ├── content.js                          # Scanner, Copilot fill, auto-send, auto-star
│   │   └── channels/                           # tiktok-adapter.js, meta-adapter.js, jt-adapter.js
│   ├── shared/                                 # pipeline.js, gemini-client.js, advisors, guards
│   └── sidepanel/                              # Side Panel UI + Test AI Playground
└── tests/
    ├── engine.test.mjs                         # 25 unit tests
    └── eval-harness.mjs                        # 44 conversation eval scenarios
```

</details>

## Verification

Requires Node.js 20+:

```bash
node tests/engine.test.mjs
node tests/eval-harness.mjs
```
