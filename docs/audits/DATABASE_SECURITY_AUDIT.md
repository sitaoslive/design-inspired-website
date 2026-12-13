# Database & Security Audit — Trinity AI

**Scope:** `drizzle/migrations/0000_plans_and_subscriptions.sql`, `docs/sql/0001_core.sql`, `0002_guardrails.sql`, `0003_customer_app_and_analytics.sql`, `src/server.ts`, `src/services/supabase-console.server.ts`, `src/routes/api/v1/webhooks/*`.

## Verified Strengths
- **Customer Isolation (`0000` & `0003`):** `plan_selections` and `customer_projects` enforce RLS `user_id = (select auth.uid())`.
- **Owner Isolation (`0001` & `0002`):** Working tables enforce `public.is_member(workspace_id)` RLS; `requireWorkspaceMember()` verifies Bearer JWT + `workspace_members` (`owner`/`editor`) server-side.
- **Database Guardrails (`0002`):** `enforce_message_guardrails` blocks suppressed emails/domains, `do_not_contact` prospects, and concurrent daily cap overruns (`pg_advisory_xact_lock`); `revoke delete on public.suppression_list from authenticated` prevents UI opt-out removal; `payments` and `events` are read-only for authenticated users.
- **Webhook Security:** Raw-body signature verification, 300s replay tolerance, `webhook_receipts` unique `(provider, event_id)` claim/release, and PII-redacted logging (`src/lib/logger.ts`).

## Security Findings
1. **CRITICAL — SQL Schemas Not Applied & Service Role Key Unset:** Live Supabase DB still only has `plans` and `plan_selections`.
2. **CRITICAL — In-Memory Rate Limiter on Stateless Edge Workers:** `src/lib/rate-limit.ts` will not enforce 60 req/min or 10 req/min limits across Cloudflare Worker isolates.
3. **HIGH — Owner MFA (AAL2) Not Enforced:** `/console/*` accepts AAL1 password sessions; must require TOTP/passkey AAL2 for owners.
4. **HIGH — `/portal/$token` Brute-Force Rate Limit:** Token lookup in `portal.server.ts` does not call `checkRateLimit` (10 req/min/IP) yet.
5. **MEDIUM — Missing `Content-Security-Policy` Header:** `src/server.ts` needs `Content-Security-Policy` with `frame-ancestors 'none'`.
6. **MEDIUM — Missing `workspace_id` / `user_id` Index on `model_usage_logs` & `project_time_logs`:** Add indexes before high-volume usage.
