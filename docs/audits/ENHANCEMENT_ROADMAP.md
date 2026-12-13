# Prioritised Enhancement Roadmap — Trinity AI

Controlled milestone plan following the Complete Audit:

### Milestone A — Production Security, DB & Edge Reliability (CRITICAL / HIGH)
1. Apply `0001_core.sql`, `0002_guardrails.sql`, `0003_customer_app_and_analytics.sql`, plus `0004_production_hardening.sql` (`brand_dna`, `agent_tasks`, `model_response_cache`, `rate_limit_buckets`, `studio_assets`, missing indexes).
2. Replace in-memory `rate-limit.ts` and `RESPONSE_CACHE` with persistent Supabase/KV-backed adapters; add rate limiting to `/portal/$token`.
3. Add `Content-Security-Policy` header in `src/server.ts` and owner MFA (`aal2`) enforcement on `/console/*`.
4. Add DB trigger & RLS test suite against local Postgres.

### Milestone B — Customer Experience & SaaS Monetisation (HIGH)
1. Persist unauthenticated `/start` plans across `/auth` redirect via `sessionStorage`.
2. Build **Trinity Brand DNA** onboarding & profile editor in `/account`.
3. Wire Stripe SaaS Checkout & monthly credit ledger for `spark`, `director`, and `studio` plans.
4. Wire interactive `/contact` support submission form.

### Milestone C — Interactive Creative Studios (HIGH)
1. Build unified **Studio Runner** (`/studio/$slug`) with pre-flight cost estimate, credit check, async job status, and private asset library (`studio_assets`).
2. Implement Cinema Studio (script → storyboard → LTX Studio), Image Studio (text/image-to-image → fal.ai), Website Studio (sitemap/copy → Framer CMS), Campaign/Social/Sound/3D workflows.

### Milestone D — Owner Command Centre & AI/Agent Intelligence (HIGH / MEDIUM)
1. Auto-generate `portal_token_hash` on project creation and add deliverable upload UI + copyable portal link in `/console/pipeline`.
2. Pin `replied` prospects at top of `/console/queue` and aggregate `project_time_logs` into Effective \$/hr on `/console/dashboard`.
3. Upgrade `model-router.server.ts` with automatic model fallbacks, actual token extraction, and quality/cost benchmarking; route `plan.server.ts` through it.
4. Wire `agent_tasks` execution registry + live financial/pipeline context into `Trinity CEO`.

### Milestone E — E2E Verification & Production Cutover
1. Add Playwright E2E suite covering Scenarios A–G + desktop/tablet/mobile visual checks.
2. Verify all external credentials & live webhook handshakes (Stripe CLI, GHL, n8n, Telegram).
