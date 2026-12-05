# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router) + Prisma + SQLite, runs locally on Node; database can move to PostgreSQL/MySQL later. Chosen by the user.

## Users

- **Marketing staff** of an online shop selling on TikTok Shop. Daily job: find and onboard KOCs (key opinion consumers), send product samples under campaigns, enter off-platform orders day by day, log complaint/swap orders, and look after their own customers. They only see their own customers.
- **Admin** (shop owner/lead): creates accounts and assigns roles, sees everything, and compares which marketing account owns the most customers / revenue.

Used mainly on desktop; phones are for quick glances.

## Product Purpose

One internal workspace to manage orders, customers and KOCs for the shop, replacing scattered spreadsheets. Success: KOCs can be added from a TikTok channel ID without manual typing, campaigns are tracked per KOC, every order and customer is attributed to a marketing account, and nobody misses a birthday / holiday / sale-day gift.

## Operating Context

- KOC sourcing happens on TikTok; the TikTok @username / channel ID is the key handle.
- Sample-sending campaigns ("gửi hàng mẫu") are applied per KOC.
- Off-platform orders ("đơn ngoài") are entered manually, grouped by day.
- Complaint and swap orders ("khiếu nại", "tráo hàng") are tracked separately.
- Customer campaigns reward volume, e.g. wholesale buyers above 20,000,000 ₫ per month.
- Data is exported to Excel for reporting.
- Currency VND, language Vietnamese.

## Capabilities and Constraints

- Roles: `ADMIN` (full access, user management, cross-account stats) and `MARKETING` (KOC, orders, customers; scoped to own customers).
- KOC lookup by TikTok username (public profile data); falls back to manual entry if TikTok blocks the request.
- KOC categories are user-managed (CRUD); follower-based tier is computed automatically as extra info.
- Orders entered manually; no marketplace API integration yet.
- Notifications in-app; email when SMTP is configured in app settings.
- Undecided: hosting/deploy target, marketplace API integration.

## Brand Commitments

Working name "MKT Manager", editable in app settings.

## Evidence on Hand

No real data, logos or brand assets yet. Do not fabricate customers or figures in the UI beyond clearly labeled demo seed data.

## Product Principles

1. Data entry must be fast: fewer fields to type, smart defaults, lookups over manual input.
2. Ownership is explicit: every customer and order belongs to a marketing account.
3. Never miss an occasion: upcoming birthdays, holidays and sale days surface proactively.
4. Everything exportable: any list can go to Excel.
