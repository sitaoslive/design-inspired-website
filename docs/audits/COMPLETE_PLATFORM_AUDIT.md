# Complete Platform Audit — Trinity AI

**Audit Date:** 2026-12-13  
**Scope:** Full-stack inspection of `TrinityAIStudio` (TanStack Start, React 19, Vite 8, Nitro/Cloudflare Workers, Supabase, AI Gateway, Console, Customer App).

## Executive Summary
The repository has a strong visual foundation, clean TypeScript/Oxlint hygiene (0 lint errors, 0 TS errors, 21 passing unit/routing tests, clean Vite/Nitro build), and a well-structured domain/console foundation (`src/domain/`, `src/lib/console*.server.ts`, `src/routes/_authenticated/console/*`, `src/routes/api/v1/webhooks/*`). However, **the platform is not yet production-ready** due to unapplied SQL migrations, missing server credentials (`SUPABASE_SERVICE_ROLE_KEY` and all 9 external provider keys absent from `.env`), in-memory-only rate limiting/caching on a stateless Cloudflare Worker target, and customer creative studios currently existing as planning/tracking workflows rather than live media-generation studios.

---

## Classified Findings

### CRITICAL-01: Console & Customer App SQL Schemas Not Yet Applied to Live Supabase
1. **What is wrong:** `docs/sql/0001_core.sql`, `0002_guardrails.sql`, and `0003_customer_app_and_analytics.sql` are staged in `docs/sql/` and have not been applied to the Supabase database (`orcpntawxpdoiiskcwta`). `src/integrations/supabase/types.ts` only contains `plans` and `plan_selections`.
2. **Why it matters:** All `/console/*` queries, `/api/v1/webhooks/*` receipts, `customer_projects`, and `funnel_events` fail against the live DB until applied (gracefully returning `setupRequired: true` in UI, but blocking real operation).
3. **What should happen:** All three SQL files must be applied via Lovable / Supabase SQL Editor, and `src/integrations/supabase/types.ts` regenerated, with an initial workspace and owner `workspace_members` row seeded.
4. **How to fix it:** Apply `0001_core.sql`, `0002_guardrails.sql`, and `0003_customer_app_and_analytics.sql` in order via Lovable Cloud / Supabase SQL Editor; insert initial `workspaces` and `workspace_members` rows.
5. **Dependencies:** Lovable Cloud / Supabase project access.
6. **How to test the correction:** Run database guardrail tests (footer check, suppression block, concurrent daily send cap, RLS non-member read = 0 rows, `customer_projects` isolation).

### CRITICAL-02: Missing Server Secrets (`SUPABASE_SERVICE_ROLE_KEY` & External Provider Keys)
1. **What is wrong:** `.env` only contains `SUPABASE_PROJECT_ID`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL` (and `VITE_*` equivalents). `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_*`, `GHL_*`, `N8N_*`, `APIFY_API_TOKEN`, `FAL_KEY`, `LTX_STUDIO_API_KEY`, `GMAIL_ACCESS_TOKEN`, `FRAMER_WEBHOOK_URL`, and `ALERT_TELEGRAM_*` are absent.
2. **Why it matters:** Every server function calling `getConsoleAdminClient()` or `requireCustomerUserId()` throws `Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY` at runtime.
3. **What should happen:** All required server-only secrets must be configured in the hosting/Lovable Cloud secret store (never prefixed with `VITE_`).
4. **How to fix it:** Populate environment secrets in Lovable Cloud / Cloudflare Workers secrets and `.env` (local dev only, never committed).
5. **Dependencies:** Account credentials for Supabase, Stripe, GoHighLevel, n8n, Telegram, and chosen AI/media providers.
6. **How to test the correction:** Verify `/console/brain` Integration Readiness panel reports `configured: true` and `fetchConsoleHeaderFn` resolves without missing-key errors.

### CRITICAL-03: In-Memory Rate Limiter & Model Cache on Stateless Cloudflare Workers
1. **What is wrong:** `src/lib/rate-limit.ts` (`BUCKETS = new Map()`) and `src/services/model-router.server.ts` (`RESPONSE_CACHE = new Map()`) store state in process memory. `vite.config.ts` targets Nitro `cloudflare-module` (stateless edge isolates).
2. **Why it matters:** Rate limits (60 req/min on webhooks, 10 req/min on `/portal/$token`) and AI response caches reset on every isolate recycle and do not share state across edge POPs.
3. **What should happen:** Rate limiting and semantic/response caching should be backed by a distributed store (e.g., Supabase Postgres / Upstash Redis / Cloudflare KV or Durable Objects).
4. **How to fix it:** Add a Postgres-backed or KV-backed rate limiter and cache table/adapter behind the existing `checkRateLimit` and `runRoutedTextTask` interfaces.
5. **Dependencies:** Supabase table or Cloudflare KV binding.
6. **How to test the correction:** Fire 61 requests across separate worker invocations and confirm HTTP 429; verify cache hit persists across cold requests.

### HIGH-01: Creative Studios Lack Interactive Production Pipelines
1. **What is wrong:** Cinema, Image, Website, Campaign, Social, Sound Lab, and 3D Studio exist in `src/lib/site-content.ts` and as status toggles in `customer_projects` (`src/routes/_authenticated/account.tsx`), but have no dedicated interactive generation workspaces.
2. **Why it matters:** Customers can generate an AI Creative Director plan (`/start`) and track studio stages, but cannot yet generate/preview/export videos, images, audio, 3D assets, or Framer sites inside the app.
3. **What should happen:** Each studio needs a unified workflow route (`/studio/$slug` or workspace tabs) with brief → cost estimate → generation job → preview → private asset library → export.
4. **How to fix it:** Build shared `studio_jobs` and `studio_assets` tables + unified Studio Runner UI connected to `model-router.server.ts` and provider adapters.
5. **Dependencies:** `FAL_KEY`, `LTX_STUDIO_API_KEY`, `FRAMER_*`, private `customer-assets` storage bucket.
6. **How to test the correction:** E2E test creating a project, running Image/Cinema/Website generation, previewing signed URLs, and verifying asset isolation.

### HIGH-02: Owner MFA (TOTP/Passkey) & 7-Day Inactivity Policy Not Enforced
1. **What is wrong:** `src/routes/_authenticated/console/route.tsx` verifies `workspace_members` via server functions, but `/auth` does not yet prompt for or enforce AAL2 (TOTP/passkey) for workspace owners, nor enforce 7-day inactivity timeout.
2. **Why it matters:** Console Spec Section 8 requires TOTP/passkey 2FA for owners since `/console` controls outbound email, Stripe deals, and prospect data.
3. **What should happen:** Enforce Supabase Auth AAL2 (`supabase.auth.mfa.getAuthenticatorAssuranceLevel()`) before granting `/console/*` access.
4. **How to fix it:** Add MFA enrollment/challenge UI on `/auth` or `/console` gate and check `aal === 'aal2'` in `requireWorkspaceMember()` (with configurable flag for initial bootstrap).
5. **Dependencies:** Supabase Auth MFA enabled on project.
6. **How to test the correction:** Attempt `/console` access with AAL1 session and verify redirect/challenge to TOTP verification.

### HIGH-03: Customer SaaS Billing & Credit Metering Not Wired to Stripe
1. **What is wrong:** `/pricing` and `/account` let customers select `spark` (\$49), `director` (\$99), or `studio` (\$199) in `plan_selections`, but there is no Stripe Checkout or credit ledger for SaaS customers (Stripe is only wired for Console agency `offers`).
2. **Why it matters:** Customers can switch plans freely in `/account` without paying or consuming creative credits.
3. **What should happen:** Selecting a paid SaaS plan should initiate Stripe Checkout (with `plans.stripe_price_id`), sync `customer_subscriptions`, and meter monthly creative credits.
4. **How to fix it:** Add `stripe_price_id` and `monthly_credits` to `public.plans`, add `credit_ledger` table, and wire SaaS checkout + webhook handler.
5. **Dependencies:** Stripe products/prices for Spark, Director, Studio.
6. **How to test the correction:** Complete Stripe test checkout for `director` plan and verify credit balance updates and gates AI generation.

### MEDIUM-01: Missing Content-Security-Policy (CSP) Header in `src/server.ts`
1. **What is wrong:** `src/server.ts` sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, and HSTS, but omits `Content-Security-Policy` (`frame-ancestors 'none'`).
2. **Why it matters:** Console Spec Section 8 requires strict CSP with `frame-ancestors 'none'`.
3. **What should happen:** Add a calibrated CSP header allowing Google Fonts, Supabase URL, and `'self'` scripts/media without breaking TanStack Start hydration.
4. **How to fix it:** Add `Content-Security-Policy` in `withSecurityHeaders()` in `src/server.ts`.
5. **Dependencies:** None.
6. **How to test the correction:** Inspect response headers in browser/curl and verify zero CSP console violations across all routes.

### MEDIUM-02: No Playwright E2E or Local Postgres Guardrail Test Suite Yet
1. **What is wrong:** Vitest covers unit/routing/signature/schema tests (21 tests), but there are no Playwright browser tests or pgTAP/local-Postgres trigger tests yet.
2. **Why it matters:** DB triggers (`enforce_message_guardrails`, `apply_suppression`, `count_revision`) and full UI flows (keyboard shortcuts, mobile responsiveness) are only verified by inspection.
3. **What should happen:** Add Playwright E2E tests and a Postgres integration test suite runnable against local Supabase Docker.
4. **How to fix it:** Add `playwright.config.ts` and `tests/e2e/*.spec.ts` + DB trigger test harness.
5. **Dependencies:** Playwright + Supabase CLI (`supabase start`).
6. **How to test the correction:** Run `npx playwright test` in CI.

### LOW-01: Deprecated `createServerFn().inputValidator()` Usage
1. **What is wrong:** Vite build emits 19 deprecation warnings for `.inputValidator()` in `src/lib/console.functions.ts`, `customer-projects.functions.ts`, and `plan.functions.ts`.
2. **Why it matters:** Future `@tanstack/react-start` major versions may remove `.inputValidator()`.
3. **What should happen:** Migrate `.inputValidator(...)` to `.validator(...)` when upgrading/maintaining server functions.
4. **How to fix it:** Verify `.validator()` signature in installed `@tanstack/react-start` 1.168.61 types and update.
5. **Dependencies:** None.
6. **How to test the correction:** Run `vite build` and confirm zero deprecation warnings.
