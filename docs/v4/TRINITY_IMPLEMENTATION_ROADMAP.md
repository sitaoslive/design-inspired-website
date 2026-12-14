# TRINITY OS — PRIORITIZED IMPLEMENTATION ROADMAP V4.0

## M1 — Database & Credential Activation (P0 Blockers)
- **Changes:** Apply `supabase/migrations/*` (via `supabase db push` or `docs/sql/ALL_MIGRATIONS_COMBINED.sql` in Supabase SQL Editor); provision private `brand-materials` storage bucket; seed owner `workspaces` and `workspace_members`; populate server secrets (`NEOKENS_API_KEY`, `STRIPE_*`, `GHL_*`, `N8N_*`, `APIFY_API_TOKEN`, `LTX_STUDIO_API_KEY`, `FAL_KEY`, `GMAIL_ACCESS_TOKEN`, `FRAMER_WEBHOOK_URL`).
- **Acceptance:** Authenticated `/account`, `/studio`, and `/console/*` load cleanly against live Supabase without `setupRequired` banners; `Test Connection` succeeds on Neokens V2.

## M2 — Live Integration & Webhook Smoke Verification (P0/P1)
- **Changes:** Execute low-cost authorised smoke tests for Neokens V2, Stripe test checkout webhook, GoHighLevel test webhook, n8n `dispatchN8nJob` → `/api/v1/webhooks/n8n`, Apify dataset fetch, LTX render polling, and fal.ai queue polling.
- **Acceptance:** Every webhook idempotency receipt (`claimWebhookReceipt`) and provider job status transition persists in Supabase.

## M3 — Multi-Brand Profiles, Custom Entitlements & Scoped Service Links (P1/P2)
- **Changes:** Add multi-brand selector per workspace, owner-editable custom per-client studio entitlements (`client_entitlements`), DB-backed Service Factory CRUD on `offers`, and expiring scoped Service Links (`service_links` token hashes).
- **Acceptance:** Client B restricted to Image Studio is blocked server-side from Cinema Studio; Service Links enforce auth, allowance, and expiry.

## M4 — Authenticated E2E Browser & Concurrency Hardening (P1)
- **Changes:** Run Playwright/browser E2E flows across Restaurant/Real Estate/Fashion customer journeys and Owner MUSE → Pipeline → Client Portal flows against seeded staging Supabase.
- **Acceptance:** Zero console/HTTP 500 errors across all authenticated routes on desktop, tablet, and mobile.
