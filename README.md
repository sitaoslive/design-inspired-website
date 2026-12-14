# Trinity AI

Trinity AI is a business operating system built around one conversational assistant and a coordinated AI workforce.

Business owners tell MUSE what they want to achieve. NEXUS plans work against an allowlisted capability registry. Specialist agents and provider adapters handle authorised tasks. The Company Brain keeps confirmed business context, while the activity and approval surfaces make work visible.

Creative production remains available as an internal capability. It is no longer the primary product experience.

## Product architecture

- MUSE — the single customer-facing business assistant.
- NEXUS — model-assisted task planning, capability validation, orchestration and recovery.
- Company Brain — customer-confirmed business profile and permission-aware memory.
- AI workforce — specialist responsibilities for strategy, sales, marketing, customer success, finance, operations and research.
- Approval desk — external actions require an explicit owner decision.
- Connector framework — customer systems are represented by scoped connection records; only verified connections may be treated as connected.
- Reliability and usage — provider observations, idempotent background jobs, AI usage logging and recovery controls.

## Customer workspace

The authenticated /account route is the Business OS entry point. It provides five customer-facing areas:

1. Home — MUSE, business snapshot, current priorities and attention items.
2. My Business — company profile, confirmed Company Brain facts and business goals.
3. Activity — a timeline of recorded changes and assistant work.
4. Approvals — a review boundary for external actions.
5. Settings — integration requests plus existing account, billing, brand and project settings.

Customers do not choose agents, models, APIs or workflow nodes. Existing creative routes remain specialist capabilities, not the primary navigation.

## Stack

- TanStack Start / TanStack Router
- React 19 and TypeScript
- Tailwind CSS v4
- Supabase PostgreSQL and Auth
- Neokens-first model routing with configured fallbacks
- Vitest and oxlint

Supabase is the only application database. Server-only modules use the service-role client only after verifying the customer bearer token and applying an authenticated user ID filter.

## Local development

    npm ci
    npm run dev
    npm run lint
    npm test
    npm run build

## Database migrations

Apply migrations in numeric order from supabase/migrations/. The current Business OS additions are:

- 20260101000044_session_inactivity_policy.sql — owner/customer session inactivity policy.
- 20260101000045_trinity_operating_system.sql — NEXUS research ingestion, customer intelligence, commercial drafts, cost evidence, billing reconciliation and recovery support.
- 20260101000046_customer_business_os.sql — customer business profiles, goals, tasks, approvals, connections, conversations, Company Brain memory and AI usage.

A combined reference script is maintained at docs/sql/ALL_MIGRATIONS_COMBINED.sql. Apply either the individual migrations in order or the combined script, not both.

## Important implementation boundary

The customer Business OS supports the conversational workspace, confirmed business memory, internal task and goal management, capability-tagged proposals, approval records, integration requests and AI usage tracking.

A connection request is not an OAuth connection. Customer-specific OAuth consent, encrypted credential storage, provider webhooks/sync, and live execution adapters still need to be enabled per provider before Trinity can read or change a customer's external systems. Until then, external tasks remain blocked or approval-gated and the UI explicitly states that no external action has run. Do not mark a provider connected manually unless credentials, scopes and a successful health check have been verified.

See docs/TRINITY_BUSINESS_OS.md for the architecture, safety model, deployment steps and remaining production work.
