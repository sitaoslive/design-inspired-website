# Trinity operating-system completion

## Database rollout

Apply Supabase migrations in order through:

1. `20260101000044_session_inactivity_policy.sql` (mainline)
2. `20260101000045_trinity_operating_system.sql`
3. `20260101000046_trinity_completion.sql`
4. `20260101000047_customer_business_os.sql`
5. `20260101000048_paid_research_acquisition.sql`
6. `20260101000049_session_inactivity_tombstones.sql`

For an existing environment, apply only migrations that have not already run. Back up the database and run the SQL regression checks in staging first. `docs/sql/ALL_MIGRATIONS_COMBINED.sql` is a fresh-install bundle, not an incremental production patch.

Migration 0045 creates the Trinity operating-system tables and supporting service/creative-memory infrastructure. Migration 0046:
- Adds the ninth Trinity DNA dimension (`brand`) to the intelligence event constraint.
- Adds query indexes used by project-scoped intelligence and private media retrieval.
- Reasserts that customer media is stored in the private `customer-assets` bucket.
- Separates subscription-plan studio access from individual contracted studio grants.
- Reserves Cinema service units and the current editable credit price atomically with the Cinema render job.

## Individual studio allowances

A platform owner can grant a customer an individual service allowance from Console → Customers & access. Each grant has a studio, monthly or lifetime allowance, duration and reason. Studio jobs reserve a unit before generation and confirm it when the deliverable is saved; failed jobs release an unconfirmed reservation. Cinema scene renders reserve the unit in the same database transaction as their credit reservation. Reusable reservation keys remain safe after expiry, running-job reservations are extended during reconciliation, and workspace reads repair missed confirmations/releases against durable job and asset records. Monthly quotas use the UTC calendar month.

Plan access remains independent: a studio included in a customer's plan does not consume a manual service grant. A managed-delivery plan does not silently gain self-serve access.

## Trinity DNA 4.0

The Account workspace and each additional brand have a nine-layer profile:
Business, Brand, Audience, Product, Creative, Marketing, Performance, Commercial and Experience.

Customer-confirmed facts are stored separately from AI-inferred observations. Creative approvals, rejections, reference selections and revision requests are captured with provenance and reuse scope. Project-scoped feedback is not reused for other projects unless the customer explicitly marks it as brand-level.

## Private provider media

Completed LTX and fal.ai outputs are downloaded server-side, validated against an HTTPS provider-host allowlist, bounded by file size, checked against their file signature and copied to the private `customer-assets` bucket. The database stores a storage path, not an expiring provider URL. The app issues short-lived signed URLs for previews and refreshes them when the workspace is reloaded.

Default provider host families are `ltx.studio` and `fal.media`. If a provider account returns a different verified CDN hostname, add it to `STUDIO_MEDIA_ALLOWED_HOSTS` as a comma-separated list of exact hostnames or parent domains. Do not add broad or unverified domains. Redirects are rejected.

## Verification

Run:

- `npm run lint`
- `npx prettier --check src/`
- `npx tsc --noEmit`
- `npm run test`
- `npm run build`

Then apply the migration to a staging Supabase project and verify plan access, an individual grant, exhausted/expired grants, Cinema render submission, media persistence, signed URL refresh, asset deletion and project-vs-brand DNA reuse before production rollout.


## Customer Business OS

Migration 0047 adds the customer-facing Business OS profile, goals, tasks, approvals, connections, conversations, messages, activity, memory and AI-usage ledger. All records are user-scoped, RLS-enabled and service-role-only; server functions must verify the user session and filter by the authenticated user ID.

## Paid research acquisition

Migration 0048 enables paid public Apify research, country-aware cache identity and database-enforced active-run deduplication. The owner-only Prospects console can start searches through Apify when `APIFY_API_TOKEN` is configured server-side. Runs are persisted before provider dispatch, deduplicated by segment/query/country/city/result target, and synchronized into a review queue. The migration preflight intentionally stops if duplicate active fingerprints already exist; reconcile those runs before retrying the migration.

A research result is not automatically a qualified lead. The owner verifies the company name and domain, imports it as a new prospect, adds a published business contact with source evidence, and manually scores it against a profitable active offer. Only then can the existing approval-gated demo queue accept it. Research does not send email or social outreach.

## Seven-day idle-session enforcement

Migration 0049 fixes the expired-session resurrection edge case in migration 0044. Session keys are derived only from the verified Supabase `session_id` JWT claim; expired activity rows are retained as tombstones, so refreshing the same expired auth session cannot recreate its activity row. Tombstones are deliberately retained rather than purged, because deleting them would permit session resurrection. Set `ENFORCE_IDLE_SESSION_TIMEOUT=true` only after migrations 0044 and 0049 are applied and the owner has tested a fresh login. Keep it false during rollout if the live schema is not yet confirmed.
