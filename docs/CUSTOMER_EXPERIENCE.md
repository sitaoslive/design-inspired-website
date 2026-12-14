# MUSE — presence, not prompting

The first experience is two steps: basic identity and a single ambition. The full Company Brain editor remains available after onboarding. The website address is stored as customer-confirmed input, not automatically fetched or treated as verified external content. Currency defaults to USD and the browser time zone is used, with disclosure and editing.

The home view leads with a daily intelligence briefing. It computes complete, tenant-scoped counts from recorded goals, tasks, approvals, and connection records, rather than the limited recent-record list. Review now works without model calls, paid providers, or Stripe. A daily briefing is persisted once per business and local calendar day, with a timestamp and evidence. Refresh replaces that day's snapshot. No review implies an external action was executed.

## Scheduler
Apply migrations through 0052 in a staging database after establishing its actual baseline. Configure TRINITY_CRON_SECRET in the deployment secret manager. Schedule a POST to /api/v1/internal/customer-reviews with Authorization: Bearer <secret> every 15 minutes using your hosting scheduler or n8n. Do not put the secret into client code or logs. The worker is bounded to 50 due businesses per tick, opt-in, serialized per customer, and skips already-reviewed local days. Observe the processed/failed counts. This is a scheduler endpoint, not a provisioned external cron service; configure and verify it in deployment.

## Next release gates
Real connector OAuth, per-tenant credential isolation and revocation; independent provider receipts; specialist artifact execution; retry/reconciliation queues; verified event ingestion and consent-based notifications; editable paid agent packages and signed Stripe activation. Keep payments disabled until configured and tested. No automatic external communication without owner approval. A daily review is a database specialist operation, not a claim of full autonomous business operation.

## Specialist draft execution

A one-tap action on an existing internal priority claims a unique durable draft and reserves one MUSE request in the same database transaction. The specialist uses the confirmed business profile and task to produce a real text deliverable. A provider response, artifact and audit record are persisted before marking the draft ready. A draft does not complete the underlying business task. Failed or unknown outcomes require reconciliation; duplicate claims are not automatically resubmitted. External tools are never invoked by this path.
