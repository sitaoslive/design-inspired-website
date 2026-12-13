# Missing Features Report — Trinity AI

Every feature below is prioritized strictly by direct customer or revenue impact:

1. **Saved Brand DNA Profile (`brand_dna`) [HIGH — Retention & Quality]:** Persisted audience, tone, colors, and reference assets so every studio automatically generates on-brand outputs without re-explaining the brand.
2. **Customer SaaS Stripe Checkout & Credit Ledger [HIGH — Revenue]:** Connects `/pricing` and `/account` (`spark`, `director`, `studio`) to real Stripe subscriptions and monthly creative credit metering.
3. **Interactive Studio Workspaces (Cinema, Image, Website, Campaign, Social, Sound, 3D) [HIGH — Core Product]:** Unified generation runner with pre-flight cost estimate, async job polling, preview, and private asset library.
4. **Pending Plan Persistence Across Auth Redirect [MEDIUM — Conversion]:** Prevents losing an unauthenticated visitor's generated plan on `/start` when they click "Save to My Projects" and sign up.
5. **Auto-Generated Portal Token + Deliverable Upload UI [MEDIUM — Delivery]:** Generates and displays the `/portal/$token` link directly on active `projects` in `/console/pipeline`, with drag-and-drop deliverable upload to private `deliverables` Storage.
6. **Agent Task Registry & Live Business Context for Trinity CEO [MEDIUM — Operations]:** `agent_tasks` table connecting `studio_goals` to specialist agents with live revenue/pipeline injection.
7. **Distributed Rate Limit & Model Response Cache [CRITICAL — Production Safety]:** Postgres/KV-backed rate limiting and caching for Cloudflare Worker isolates.
8. **Effective USD/Hour Dashboard Chart [LOW — Margin Visibility]:** Aggregates `project_time_logs` against `payments` by `offer_code` in `/console/dashboard`.
