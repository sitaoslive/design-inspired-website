# TrinityAIStudio — Persistent Memory

> Project-specific memory for TrinityAIStudio. Keep the project isolated and update high-signal decisions only.

## Project Identity
- Repository: https://github.com/sitaoslive/design-inspired-website.git.
- Standalone TanStack Start application; no cross-project code or configuration.
- Supabase PostgreSQL/Auth is the only application database.

## Product Direction
- Trinity AI is a Business Operating System, not primarily an image/video generation studio.
- Customer promise: "Your business. One intelligence."
- MUSE is the single customer-facing assistant; NEXUS is the orchestrator; Company Brain is verified customer memory; specialist agents are hidden internal workers.
- Creative production remains an internal capability coordinated by MUSE/NEXUS.
- Customer workspace entry is /account with Home, My Business, Activity, Approvals and Settings.

## Architecture & Stack
- TanStack Start/Router, React 19, TypeScript, Tailwind CSS v4, Supabase, Vitest, oxlint.
- AI gateway: src/services/trinity-intelligence.server.ts, Neokens-first with configured fallbacks.
- Customer Business OS server functions live in src/lib/customer-business.server.ts and src/lib/customer-business.functions.ts.
- Shared Business OS types and action policy live in src/domain/customer-business.ts.
- Customer-facing components live in src/components/business/.
- NEXUS capability registry and model-assisted planner validate against an allowlist; the server derives cost/tier/approval policy.

## Security & Product Rules
- All customer business tables are service-role only with RLS enabled; server functions must verify the bearer token and filter every query by the authenticated user ID.
- Customer-confirmed, system-observed and AI-inferred memory must remain distinguishable. Only confirmed/observed facts enter verified MUSE context.
- External messages, CRM changes, publishing, financial actions, paid research and creative generation must remain approval-gated.
- Approval is not execution. Never report external work as complete without verifiable provider evidence.
- Connection requests are not OAuth connections. Never mark a provider connected without verified credentials, scopes and health check.
- Do not expose agent/model/API selection to customers. Keep the customer interface simple.

## Database
- Migrations are ordered in supabase/migrations/; latest additions are 0044 session inactivity, 0045 Trinity operating system, 0046 customer Business OS.
- Combined SQL reference: docs/sql/ALL_MIGRATIONS_COMBINED.sql.
- Apply individual migrations in order or the combined SQL, not both.

## Engineering Conventions
- Server modules use *.server.ts; avoid server-only imports.
- Cloudflare Worker runtime: prefer Web APIs over Node-only APIs.
- Oxlint enforces no unsafe type assertions and a 600-line file limit.
- Use npm.cmd / npx.cmd in Windows PowerShell when execution policy blocks scripts.
