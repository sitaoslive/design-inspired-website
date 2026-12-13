# Requirements Traceability Matrix — Trinity AI v3.0

| Requirement | Implementation | Test / Verification | Status |
| :--- | :--- | :--- | :--- |
| Platform Separation (Customer / Owner / NEXUS) | `/_authenticated/account` + `/studio` vs `/console/*` + `requireWorkspaceMember()` + RLS (`0001`–`0006`) | `console-routes.test.ts` + RLS policies | **Implemented (SQL pending apply)** |
| MUSE Executive Assistant (`ASK` / `PLAN` / `EXECUTE`) | `src/lib/muse.server.ts`, `muse.functions.ts`, `src/routes/_authenticated/console/muse.tsx` | `nexus-muse.test.ts` + `console-routes.test.ts` | **Implemented** |
| NEXUS Task Planner & In-Flight Deduplication | `src/services/nexus.server.ts`, `nexus_task_graphs`, `nexus_task_nodes` | `nexus-muse.test.ts` | **Implemented** |
| Universal Capability Registry | `src/domain/capability-registry.ts`, `public.nexus_capabilities` | `nexus-muse.test.ts` | **Implemented** |
| Neokens V2 Gateway & Model Registry | `src/services/neokens.server.ts`, `src/lib/neokens.server.ts`, `/console/models` | `neokens.test.ts` | **Implemented (requires `NEOKENS_API_KEY`)** |
| Advanced 5-Tier Routing & Token/PII Redaction | `src/domain/ai-router.ts`, `src/services/trinity-intelligence.server.ts` | `neokens.test.ts`, `nexus-muse.test.ts` | **Implemented** |
| Atomic Budget Reservations & Limits | `reserveWorkspaceBudget()`, `budget_reservations`, `neokens_gateway_config` | `neokens.test.ts` | **Implemented** |
| LTX Video & Cinematic Continuity Bible | `video_production_bibles` (`0006_nexus_and_muse.sql`), `runLtxStudioRender` | Schema + adapter | **Adapter & Schema Ready (requires `LTX_STUDIO_API_KEY`)** |
| Apify Incremental Research | `runApifyActor`, `dispatchN8nResearchRun`, `prospects` + cache check | `console-routes.test.ts` | **Adapter & Workflow Ready (requires `APIFY_API_TOKEN`)** |
| Framer Website Handoff | `notifyFramerCms`, `framer_web` capability (approval-gated) | `nexus-muse.test.ts` | **Webhook Adapter Ready (requires `FRAMER_WEBHOOK_URL`)** |
| GoHighLevel & Studio Console | `ghl.server.ts`, `/api/v1/webhooks/ghl`, `/console/queue`, `prospects`, `pipeline` | `console-routes.test.ts`, `domain.test.ts` | **Implemented (requires GHL keys)** |
| Stripe Billing & 48h Reconciliation | `stripe.server.ts`, `/api/v1/webhooks/stripe`, `reconcilePaymentsFn` | `console-routes.test.ts` | **Implemented (requires Stripe keys)** |
| Gmail Personal Inbox | `getIntegrationsHealth()` (`GMAIL_ACCESS_TOKEN` check), `gmail_inbox` capability | `nexus-muse.test.ts` | **Capability Registered (OAuth flow pending creds)** |
