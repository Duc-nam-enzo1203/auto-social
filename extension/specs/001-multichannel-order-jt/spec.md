# Feature Specification: Multi-Channel Auto-Reply, Order & Exchange Control (TikTok + Meta + J&T + Google Sheet)

**Feature Branch**: `001-multichannel-order-jt`  
**Created**: 2026-12-04  
**Status**: Approved  
**Input**: User requirements from `/grill-me` and Spec Kit alignment.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - TikTok Shop Order, Variant & Exchange Automation (Priority: P1)
As a TikTok Shop operator, I want the extension to auto-reply in Seller Center chat, inspect order status and product variants (size & color), extract customer phone/address/ID from the order details when an exchange is requested, save new exchange requests to Google Sheet (without duplicating existing ones), and look up existing exchange orders on J&T Express.

**Why this priority**: TikTok Shop is the primary active channel with existing `auto-tik` logic that needs deeper order/exchange control.

**Independent Test**: Open a TikTok Shop Seller Center chat thread with an order card; trigger a size/color inquiry, a new exchange confirmation, and an existing-exchange delivery inquiry. Verify variant reading, Google Sheet append (with dedup), and J&T lookup.

**Acceptance Scenarios**:
1. **Given** a customer asks about available sizes/colors or order items, **When** the TikTok adapter reads the order card and product variants, **Then** the reply accurately states the order status and size/color availability.
2. **Given** a customer requests and confirms a new exchange on TikTok, **When** the customer has no open exchange row in Google Sheet, **Then** the extension extracts `customerId`, `customerName`, `phone`, `address`, `orderId`, `product/size/color` from the TikTok order card/detail and appends 1 row to Google Sheet without asking for phone/address in chat.
3. **Given** a customer already has an exchange order or asks about an existing exchange order's delivery status, **When** the extension detects an existing order, **Then** it does NOT append a duplicate row to Google Sheet and instead queries J&T Express by `phone` or `orderId/trackingId` to report the real-time status.

---

### User Story 2 - J&T Express Lookup via Active Chrome Session (Priority: P1)
As a shop operator, I want the extension to query `https://shop.jtexpress.vn/orderTable` using my already-logged-in Chrome session by customer phone number or order/customer ID, so customers receive accurate delivery status for exchange orders and external orders.

**Why this priority**: Accurate J&T status lookup is required by both TikTok exchange tracking and Meta Fanpage order tracking.

**Independent Test**: Ensure Chrome is logged into `https://shop.jtexpress.vn/orderTable`, invoke J&T lookup with a phone number or order ID, and verify normalized status output and fail-safe Handoff cases.

**Acceptance Scenarios**:
1. **Given** an active authenticated session on `shop.jtexpress.vn/orderTable` and a unique matching order for the given phone/ID, **When** J&T lookup runs, **Then** `jt-advisor.js` translates the J&T status into a natural Vietnamese customer reply (cached for 5–10 minutes).
2. **Given** multiple active J&T orders match the same phone number without a disambiguating order ID, **When** J&T lookup runs, **Then** the pipeline triggers **Human Handoff** (red alert + badge) instead of guessing.
3. **Given** the J&T session is expired or returns an authentication/network error, **When** J&T lookup runs, **Then** the pipeline triggers **Human Handoff** and notifies staff to re-login to `shop.jtexpress.vn`.

---

### User Story 3 - Meta Business Suite Consultation & Order Capture (Priority: P2)
As a Meta Fanpage operator using `https://business.facebook.com/latest/inbox/all...`, I want the extension to consult customers according to my uploaded consultation script and product catalog (size/color), freely collect phone + address + customer ID for new orders or exchange orders, save them to Google Sheet, and check J&T for existing orders.

**Why this priority**: Extends the exact same order/exchange/J&T control to Meta Fanpage without platform phone/address chat restrictions.

**Independent Test**: Open a conversation in Meta Business Suite, test consultation flow with uploaded script/products, provide phone + address for a new order -> verify Google Sheet row creation; ask about an existing order -> verify J&T lookup.

**Acceptance Scenarios**:
1. **Given** a customer messages on Meta Business Suite, **When** the consultation flow is active (Copilot or Auto-send), **Then** the bot follows the uploaded consultation script and product catalog (size/color).
2. **Given** a Meta customer wants to place a new order or exchange order and provides phone + address, **When** the info is complete and no open duplicate exists, **Then** the extension saves 1 row (`Kênh: Meta`, `Loại đơn: Đơn mới` or `Đơn đổi`) to Google Sheet.
3. **Given** a Meta customer already has an order and asks where their order is, **When** the extension has their phone/ID, **Then** it queries J&T Express without creating a new Sheet row.

---

### User Story 4 - Google Sheet Integration via Apps Script Web App (Priority: P1)
As a shop operator, I want the extension to connect to my Google Sheet via a simple Google Apps Script Web App URL (no OAuth setup needed) to append new/exchange orders and check for existing orders.

**Acceptance Scenarios**:
1. **Given** a valid Apps Script Web App URL configured in Side Panel, **When** an order/exchange is saved, **Then** a row with 11 standardized columns is appended.
2. **Given** an existing open order/exchange for the same customer ID or phone + product, **When** the customer asks again, **Then** duplicate row creation is prevented.

---

### Edge Cases & Clarifications *(from `/speckit.clarify`)*
- **Shopee Seller Centre:** Explicitly deferred to a future phase; architecture MUST remain channel-agnostic so `shopee-adapter.js` can be plugged in later without rewriting `pipeline.js`.
- **TikTok Policy Compliance:** `policy-guard.js` MUST continue blocking phone/address/links in outbound TikTok replies, while Meta allows collecting phone/address in chat.
- **Operating Modes:** Both TikTok and Meta MUST support **Copilot** and **Auto-send**.

## Requirements *(mandatory)*

### Functional Requirements
- **FR-001**: System MUST abstract channel DOM interactions behind a unified channel adapter contract (`tiktok-adapter.js`, `meta-adapter.js`).
- **FR-002**: TikTok adapter MUST extract order status, product variants (size, color), and customer details (`customerId`, `customerName`, `phone`, `address`) from Seller Center order cards/details.
- **FR-003**: Meta adapter MUST read/send messages and extract `customerId` and `customerName` on `https://business.facebook.com/latest/inbox/*`.
- **FR-004**: System MUST provide `sheet-client.js` communicating with Google Apps Script Web App URL for `checkExisting` and `appendOrder`.
- **FR-005**: System MUST provide `jt-bridge.js`, `jt-adapter.js`, and `jt-advisor.js` to query `https://shop.jtexpress.vn/orderTable` by phone or order/customer ID using the active Chrome session, with 5–10 min caching and Human Handoff on ambiguity or expired session.
- **FR-006**: `pipeline.js` MUST route: Handoff -> Existing Order / J&T Lookup -> New Order / Exchange Capture -> Size/Variant Advice -> Rules -> Consultation Flow / Local KB -> Gemini AI (with PII masking) -> Channel-specific Policy Guard.

### Key Entities
- **ChannelContext**: `{ channel: 'tiktok' | 'meta', conversationId, customerId, customerName, phone?, address?, messages, orderContext, productContext, variants? }`
- **SheetOrderRow**: `{ timestamp, channel, orderType: 'Đơn mới' | 'Đơn đổi', customerId, customerName, phone, address, platformOrderId, itemSpec, note, status }`
- **JTOrderResult**: `{ found: boolean, ambiguous?: boolean, authError?: boolean, trackingId?, status?, updatedAt?, rawStatus? }`

## Success Criteria *(mandatory)*
- **SC-001**: All existing and new unit tests in `tests/engine.test.mjs` and `tests/eval-harness.mjs` pass under Node.js >= 20.
- **SC-002**: TikTok exchange flow saves 100% of required fields (`SĐT`, `Địa chỉ`, `ID khách hàng`, `SP/Màu/Size`) to Google Sheet without asking for phone/address in TikTok chat.
- **SC-003**: Meta Business Suite consultation & order capture works in both Copilot and Auto-send modes.
- **SC-004**: J&T lookup accurately reports single-match orders and triggers Human Handoff on multi-order phone collisions or expired sessions.
