# Owner Command Centre Audit — Trinity AI

**Scope:** `/_authenticated/console/*` (`route.tsx`, `queue.tsx`, `prospects.tsx`, `pipeline.tsx`, `dashboard.tsx`, `brain.tsx`).

## Module-by-Module Status
| Module | Status | Gaps Identified |
| :--- | :--- | :--- |
| **Console Shell (`route.tsx`)** | Wired | Shows quota bar (`Demos today`, `Sends`, `Replies waiting`) + red reply alert banner. Needs owner MFA gate (`aal2`) and dedicated navigation to Settings / Agency Clients. |
| **Approval Queue (`queue.tsx`)** | Wired | Side-by-side demo video + draft editor, `A/R/S/E` shortcuts, Realtime `postgres_changes`, failed job retry, daily planner trigger. Needs pinned replies section at top of queue and inline guardrail refusal reason badge. |
| **Prospects (`prospects.tsx`)** | Wired | Filters (status, segment, city), manual add enforcing `source_url`, detail drawer with events timeline, Demo/Disqualify/Suppress actions. Missing `score >= X` & `next_action_at` due filters in UI, and pagination for >200 rows. |
| **Pipeline (`pipeline.tsx`)** | Wired | Replied → Proposal Sent → Checkout Sent → Won columns, 6-slide PDF/print proposal, Stripe Checkout link, Start/Stop project timers, 48h Stripe reconciliation. Missing deliverable upload UI and manual portal token generator on project cards. |
| **Dashboard (`dashboard.tsx`)** | Wired | Revenue vs \$10K target, MRR, 90d demos/replies, offer revenue, rule callouts, and SaaS Funnel (planner visits, plans generated, signups/plan, plan switches). Missing effective \$/hr chart from `project_time_logs` and median minutes-to-reply calculation. |
| **Trinity CEO & Brain (`brain.tsx`)** | Wired | Ask Trinity CEO briefing, Company Brain CRUD, Goal Engine CRUD, Model Router spend/cache metrics, 9-provider Integration Readiness. Missing autonomous goal-to-task delegation queue (`agent_tasks`) and Brain search/tagging UI. |

## Missing Cross-Module Connections
- **Client → Project → Portal Token:** When Stripe `checkout.session.completed` creates a `projects` row, it does not yet auto-generate and hash (`SHA-256`) a 32-byte `portal_token_hash` with 90-day expiry or show the copyable `/portal/<token>` link in `/console/pipeline`.
- **Replied Prospect → Queue Pinning:** Replies are shown in `/console/pipeline` and the top red banner, but are not yet pinned at the top of `/console/queue` for immediate 1-click response.
- **Time Logs → Dashboard Effective \$/hr:** `project_time_logs` records duration in `pipeline.tsx`, but `getDashboardData()` does not yet aggregate `duration_seconds` by `offer_code` to display effective USD/hour.
