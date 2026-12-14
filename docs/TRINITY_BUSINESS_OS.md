# Trinity AI — Business Operating System

## Product promise

**Your business. One intelligence.**

The customer does not come to Trinity to choose an image model, video generator, agent or workflow. They tell MUSE the business outcome they want. MUSE understands the request, uses verified company context, creates useful internal work, and prepares external actions behind explicit approval and integration boundaries.

Creative production is one capability that the workforce can call when it supports a business objective.

## Runtime architecture

Customer
  |
  v
Business Workspace (/account)
  |-- Home / MUSE
  |-- My Business / Company Brain
  |-- Activity
  |-- Approvals
  '-- Settings / Integration requests
          |
          v
MUSE customer assistant
  |-- reads customer-confirmed profile and memory
  |-- reads active goals, tasks and connection state
  |-- returns validated structured proposals
  '-- creates internal tasks or approval-gated records
          |
          v
Shared capability registry
  |-- capability allowlist validation
  |-- registry-derived approval classification
  |-- connector readiness checks
  '-- explicit external-action boundary
          |
          v
NEXUS planner and platform runtime
  |-- model-assisted capability selection
  |-- registry-derived tier and cost policy
  |-- idempotent execution graph
  |-- provider observations and recovery
  '-- verified completion only
          |
          v
Specialist capabilities and provider adapters
  |-- research
  |-- sales / CRM drafts
  |-- finance reconciliation
  |-- marketing and customer success
  |-- image / video / web production
  '-- background workflows

MUSE is the customer interface, the Company Brain is customer memory, the shared registry classifies proposed capabilities, and the approval desk is the human control plane. The model-assisted NEXUS planner is integrated into the platform orchestration path. Customer MUSE currently creates capability-tagged task and approval records; dispatching those tenant tasks through the full NEXUS execution graph remains gated on customer OAuth, secret vaulting and provider-specific execution adapters.

## Customer data model

Migration 0046_customer_business_os adds user-scoped tables:

| Table | Purpose |
| --- | --- |
| customer_business_profiles | Confirmed company identity, offer context, audience, goals, currency and timezone. |
| customer_business_memory | Facts with provenance: customer-confirmed, system-observed or AI-inferred. Only confirmed/observed facts enter MUSE's verified context. |
| customer_business_goals | Business outcomes and target dates. |
| customer_business_tasks | Internal work and external action proposals, capability ID, status, department, connector and approval state. |
| customer_business_approvals | Separate record of owner authorisation and execution state. |
| customer_business_connections | Provider connection state and connection requests. This table does not store provider secrets. |
| customer_business_conversations / customer_business_messages | Customer-owned MUSE conversation history. |
| customer_business_activity | Audit-friendly customer activity timeline. |
| customer_business_ai_usage | Provider, model, tokens, estimated cost and latency per assistant request. |

All these tables have RLS enabled and direct access revoked from anon and authenticated. Server functions verify the bearer token with Supabase Auth, obtain the authenticated user ID, and constrain every query by that ID before using the service-role client.

## MUSE behaviour and safety

- One customer-facing assistant; no agent or model picker.
- The assistant only receives the customer's own profile, confirmed memory, goals, open tasks, connection states and recent conversation.
- Model output is schema-validated before it can create records.
- Proposed capability IDs are checked against the server-side capability registry. Unknown and customer-disallowed capabilities are rejected.
- The model cannot choose its own approval policy.
- Internal planning tasks can be created directly.
- External messages, CRM changes, publishing, financial actions, research spend and creative generation become blocked or approval-gated tasks.
- Missing integrations produce a needs_connection state.
- Owner authorisation is recorded separately from execution.
- An approved action is not reported as executed. It remains blocked until a verified provider execution handler exists and returns terminal evidence.
- Customer MUSE is rate-limited to 30 requests per hour per user and records model usage.

## NEXUS planning and execution

The NEXUS planner asks the configured model to select from UNIVERSAL_CAPABILITY_REGISTRY. The server rejects unknown capabilities, excludes owner-only Gmail access for non-platform users, and derives tier, default estimated cost and approval requirements from the registry. If model output is malformed or the planner is unavailable, NEXUS uses the deterministic fallback plan. Customer MUSE also validates proposed capability IDs against the shared registry and derives task/approval policy server-side, but it does not yet dispatch customer tasks through the full NEXUS execution graph.

NEXUS execution enhancements in migration 0045 include:
- durable Apify run records and dataset ingestion;
- research reuse and cache checks;
- evidence-backed CRM draft preparation rather than direct sending;
- Stripe checkout/payment reconciliation without creating charges or refunds;
- allowlisted, HMAC-signed n8n jobs with idempotency and uncertain-outcome handling;
- provider result observation and recovery;
- financial cost and customer service evidence for the owner business snapshot.

## Integration rollout boundary

The Settings screen currently records connection requests and shows a provider as connected only when the database has a verified connected state. It does not implement OAuth consent or collect credentials.

Before enabling each customer connector, implement and verify:

1. Provider app registration, redirect URIs and minimum scopes.
2. OAuth state, PKCE where supported, callback validation and token refresh.
3. Encrypted credential storage or a managed secret vault. Never store plaintext access or refresh tokens in the connection metadata table.
4. Per-customer connection ownership, revocation and health checks.
5. Provider-specific read/sync adapters with source timestamps and provenance.
6. Provider-specific write adapters with idempotency keys and explicit action policies.
7. Webhook signature verification, replay protection and reconciliation.
8. Integration tests using sandbox accounts and negative permission cases.

Recommended rollout order: Google Workspace (read-only email/calendar), HubSpot or GoHighLevel (CRM read + draft creation), Shopify (catalogue/order read), Stripe (read-only billing reconciliation), QuickBooks/Xero (read-only finance), Slack, ClickUp, then Meta/Mailchimp publishing. Enable write scopes only after read paths, permissions and audit logs are proven.

## Deployment

1. Apply migration 0044, then 0045, then 0046 (Trinity completion), then 0047 (Customer Business OS) in Supabase.
2. Deploy the application with the existing Supabase and model-provider secrets configured.
3. Confirm /account loads for an authenticated customer and the Company Brain profile can be saved.
4. Send a MUSE request and verify conversation, usage, task and activity rows are scoped to that user.
5. Verify a second user cannot read or mutate the first user's data.
6. Verify external proposals are needs_connection when no verified connection exists.
7. Verify authorising a proposal does not call an external provider or mark the task completed.
8. Run lint, tests and production build; inspect GitHub Actions before merging.

## Remaining production work

This branch is a substantial first vertical slice, not a claim that every business application is already autonomously connected.

- Implement customer OAuth and encrypted token lifecycle for each selected provider.
- Implement customer-specific read/sync and write execution handlers.
- Add a platform admin queue to provision and monitor customer connection requests.
- Add scheduled task execution and proactive monitoring after connector reliability is proven.
- Add team seats, workspace roles and approval delegation.
- Add source-backed revenue, margin, sales and marketing dashboards after data integrations are live.
- Add tenant-level AI budgets and subscription entitlements for Business OS usage.
- Add end-to-end tests against Supabase and provider sandboxes.
