# NEXUS durable worker deployment

Apply migrations 0045 through 0049 in order. The app now queues EXECUTE and owner-approved workflow requests; the worker processes one persisted step per authenticated tick.

Configure the existing server-only TRINITY_CRON_SECRET. Schedule POST requests to /api/v1/internal/nexus-worker with Authorization: Bearer <secret>. Use a trusted scheduler (n8n, Supabase Cron with Vault, or your hosting scheduler); no secrets belong in Git. A one-minute interval is suitable initially. Do not activate until staging and provider checks pass. The endpoint does not accept a workspace or a user from the caller.

The worker rechecks owner membership, approval and reserved budget. External interruptions are quarantined, never automatically resubmitted. Deterministic database-only interruptions may retry with bounded backoff. Provider costs still need verified reconciliation. Existing legacy running graphs without a worker token are not automatically replayed.

Before deployment, run the verification workflows, apply migration 0048 on staging, test concurrent claims, interruption, emergency stop, and one provider sandbox request. Verify the queue drains after browser closure and that reservations reconcile. Configure an alert for old queued jobs and expired leases.

An opt-in GitHub Actions scheduler is included in `.github/workflows/nexus-worker.yml`. Set repository variable `TRINITY_NEXUS_WORKER_ENABLED=true`, variable `TRINITY_NEXUS_WORKER_URL` to the deployed HTTPS endpoint, and repository secret `TRINITY_CRON_SECRET` to the matching server secret only after staging verification. GitHub cron may run late; use a dedicated scheduler for strict latency. Do not run multiple schedulers unless desired; atomic claims prevent overlapping execution of the same step.
