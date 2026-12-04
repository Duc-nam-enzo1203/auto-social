# Tasks: Multi-Channel Auto-Reply, Order & Exchange Control

**Input**: Design documents from `specs/001-multichannel-order-jt/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md)

## Milestone 1: Multi-Channel Foundation, Google Sheet & TikTok Enhancement

- [ ] **T001** Update `manifest.json` with `host_permissions` and `content_scripts` entries for `https://business.facebook.com/latest/inbox/*`, `https://shop.jtexpress.vn/*`, and `https://script.google.com/*`.
- [ ] **T002** Create `docs/google-apps-script-template.js` providing `doPost` / `doGet` for the 11-column `DonHang_DonDoi` Google Sheet (supports `checkExisting` and `appendOrder` with deduplication).
- [ ] **T003** Create `src/shared/sheet-client.js` with `checkExistingOrder` and `appendOrderToSheet`, plus timeout & error handling.
- [ ] **T004** Refactor `src/shared/policy-guard.js` to accept `channel` (`'tiktok' | 'meta'`) so TikTok enforces strict PII/link blocking while Meta allows requesting phone/address in chat.
- [ ] **T005** Refactor `src/content/dom-adapter.js` into `src/content/channels/tiktok-adapter.js` and extend it to extract customer `phone`, `address`, `customerId`, and product variants (`size`, `color`) from TikTok Seller Center.
- [ ] **T006** Update `src/shared/size-advisor.js` and `src/shared/order-advisor.js` to use variant (`size`, `color`) context and exchange-sheet hooks.
- [ ] **T007** Add Google Sheet URL configuration & test-connection button in `src/sidepanel/sidepanel.html` and `src/sidepanel/sidepanel.js`.
- [ ] **T008** Add unit tests for `sheet-client.js` (mocked fetch), channel-aware `policy-guard.js`, and TikTok exchange capture in `tests/engine.test.mjs`.

## Milestone 2: J&T Express (`shop.jtexpress.vn/orderTable`) Lookup & Fail-Safe Handoff

- [ ] **T009** Create `src/shared/jt-advisor.js` to normalize J&T tracking statuses into customer-friendly Vietnamese replies and handle `ambiguous` (multi-order) / `authError` (session expired) states.
- [ ] **T010** Create `src/content/channels/jt-adapter.js` to query `https://shop.jtexpress.vn/orderTable` by phone number or order/customer ID using the active logged-in Chrome session.
- [ ] **T011** Create `src/background/jt-bridge.js` to route lookup requests from `service-worker.js` to `jt-adapter.js` (including 5–10 minute in-memory/storage cache per phone/ID).
- [ ] **T012** Integrate J&T lookup + Sheet dedup into `src/shared/pipeline.js` and `src/background/service-worker.js` (existing order -> J&T lookup; new exchange -> Sheet append).
- [ ] **T013** Add J&T status & Human Handoff test cases (single match, multi-order collision, expired session) to `tests/engine.test.mjs` and `tests/eval-harness.mjs`.

## Milestone 3: Meta Business Suite (`business.facebook.com/latest/inbox`) & Consultation Flow

- [ ] **T014** Add Meta Business Suite selectors to `src/content/selectors.js` and implement `src/content/channels/meta-adapter.js` (read thread, extract `customerId`/`customerName`, fill/send in Copilot & Auto-send).
- [ ] **T015** Update `src/content/content.js` to detect active channel (`tiktok` vs `meta`) and load the corresponding channel adapter seamlessly.
- [ ] **T016** Add Meta consultation script & product variant catalog upload/editor to `src/sidepanel/sidepanel.html` and `src/sidepanel/sidepanel.js`.
- [ ] **T017** Implement Meta PII extraction (phone + address from chat history) and new-order / exchange-order routing in `src/shared/pipeline.js`.
- [ ] **T018** Add Meta consultation + order capture + J&T lookup scenarios to `tests/engine.test.mjs` and `tests/eval-harness.mjs`; run full test suite (`node --test tests/engine.test.mjs` & `node tests/eval-harness.mjs`).
