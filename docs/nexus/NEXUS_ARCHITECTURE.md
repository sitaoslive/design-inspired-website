# NEXUS Central Intelligence Architecture (v3.0)

## Three Architectural Environments
1. **Trinity Customer Platform**: `/`, `/studios`, `/industries`, `/pricing`, `/start`, `/auth`, `/account` (`brand_dna`, `customer_projects`, `credit_ledger`), `/studio` (`FAST`/`PRO`/`CINEMA`, `studio_assets`), `/portal/$token`. Strictly isolated via Supabase RLS (`user_id = auth.uid()`).
2. **Trinity Owner Command Centre**: `/console/muse`, `/console/queue`, `/console/prospects`, `/console/pipeline`, `/console/dashboard`, `/console/brain`, `/console/models`. Protected by `requireWorkspaceMember()` + `workspace_members` RLS + optional `ENFORCE_OWNER_MFA=true` (`aal2`).
3. **Trinity NEXUS (`src/services/nexus.server.ts` + `src/services/trinity-intelligence.server.ts`)**: Shared orchestration, task graph planning (`nexus_task_graphs`, `nexus_task_nodes`), capability registry (`src/domain/capability-registry.ts`), 5-tier model routing (`src/domain/ai-router.ts`), atomic budget reservations (`budget_reservations`), and multi-layer caching.

## Companion Documentation
- **Model Routing, Neokens V2, Cost, Cache, Prompt, Context, Security:** See `docs/neokens/*` (`NEOKENS_INTEGRATION.md`, `MODEL_REGISTRY.md`, `MODEL_ROUTING.md`, `COST_INTELLIGENCE.md`, `CACHE_ENGINE.md`, `PROMPT_OPTIMISATION.md`, `CONTEXT_ENGINE.md`, `AGENT_MODEL_ASSIGNMENTS.md`, `SPENDING_LIMITS.md`, `SECURITY_AND_PRIVACY.md`).
- **Capability Registry:** `src/domain/capability-registry.ts` + `public.nexus_capabilities`.
- **MUSE Executive Assistant:** `src/lib/muse.server.ts`, `src/lib/muse.functions.ts`, `src/routes/_authenticated/console/muse.tsx` (`ASK` / `PLAN` / `EXECUTE` modes, approval gating).
- **LTX Video & Continuity:** `public.video_production_bibles` (`docs/sql/0006_nexus_and_muse.sql`), `runLtxStudioRender` (`src/services/external-adapters.server.ts`).
- **Apify & Framer:** `runApifyActor` and `notifyFramerCms` (`src/services/external-adapters.server.ts`), gated by NEXUS task plans and approvals.
