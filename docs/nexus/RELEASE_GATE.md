# Deployment preflight and release gate

Before enabling the NEXUS scheduler, set TRINITY_EXPECTED_SUPABASE_PROJECT_REF to the independently confirmed production project ref. SUPABASE_URL and VITE_SUPABASE_URL must refer to that same HTTPS Supabase project. Custom domains are not supported by this strict gate. The gate does not change any project or apply migrations.

POST /api/v1/internal/deployment-readiness with the existing cron Bearer secret is read-only. It verifies matching configured project references, service-role access to 17 core tables and the bound platform owner's membership. Missing schema or mismatch returns 503. A green preflight is necessary but not sufficient: it does not prove RPC signatures, data correctness, external credentials or actual delivery.

The scheduled worker uses the same gate before running jobs. Returned provider polling failures, failed fulfillment and review outcomes now produce attention instead of a green heartbeat. A tick that finds no work is not a live integration smoke test. Keep real payment, social publishing, automatic reply, paid research and hosted agent flags disabled until each sandbox test passes.

Apify research no longer claims a cache hit merely because a run was submitted, nor skips a specific query based only on segment count. Actor names use the provider's owner~actor format and credentials use Authorization headers rather than query strings. Paid direct research now honors TRINITY_ENABLE_PAID_RESEARCH. Dataset completion, verified costs, stale legacy cache cleanup and end-to-end ingestion remain required before enabling it.

Required production evidence: the exact project refs, deployment revision, current migration list, a successful read-only preflight, account-specific provider read checks, real sandbox checkout/refund, sample fulfillment, authorized private media and messaging tests, scheduler heartbeat and owner reconciliation. Do not infer deployment from GitHub tests.
