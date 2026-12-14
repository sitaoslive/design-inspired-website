# Continuation Review — 2026-12-14

## Verified on the current main branch

GitHub Actions verification passed on commit `7c19d569a95844f122e41f74a2584d7c82b9b9a7`:

- Oxlint: 0 warnings, 0 errors.
- TypeScript: passed.
- Vitest: 22 test files, 79 tests passed.
- Production Cloudflare build: passed.
- Cinema browser export workflow: passed.
- Database credit regression workflow: passed against disposable PostgreSQL.

The original main-branch review was code-only. Follow-on PR #1 now adds migrations 0047–0049; they have not been applied to the live Supabase project.

## Fixes pushed

- Owner-console MFA enforcement checks the current, verified Supabase JWT `aal` claim for `aal2`, rather than merely checking whether the account has an enrolled factor. This remains gated by `ENFORCE_OWNER_MFA=true`.
- Added account-page TOTP enrollment, QR/manual setup, challenge, verification, and session-assurance status. Console sessions that need MFA are routed to the account verification screen.
- Added password recovery and passwordless email sign-in to the auth page. The Supabase redirect allow-list must include the app's `/auth` and `/account` destinations.
- Model-router fallback discards partial output from a failed primary stream instead of concatenating it with the fallback answer. Cache expiry starts after generation completes.
- Prospect qualification-score reads are restricted to prospects in the current result page.
- Added regression coverage for model-stream fallback, Supabase assurance parsing, provider request IDs, bounded webhook bodies, worker-safe file encoding/validation, and Gmail draft header safety.
- Split customer authentication, private brand-material storage, and cinema operations into focused server modules; consolidated customer session verification.
- Replaced unsafe external-response/form-value assertions with runtime validation and removed impure time reads from render paths.
- Replaced Node `Buffer` file handling with bounded Web API base64 encoding/decoding and byte-signature checks for brand materials, acquisition demos, project deliverables, reference analysis, and Gmail draft payloads.
- Preserved external media request IDs and avoided automatic credit refunds when a provider job was submitted but its tracking record could not be persisted.
- Added a streaming 1 MiB request-body limit to Stripe, GoHighLevel, and N8N webhooks, and rate-limit those webhook endpoints using Cloudflare's client-IP header rather than trusting arbitrary forwarded-IP values.
- Required a trusted HTTPS origin for customer billing return URLs instead of falling back to a fake domain.
- Prevented Gmail draft header injection and stopped returning a fake draft ID when Google's response is incomplete.
- Upgraded GitHub Actions checkout to `v7.0.1` and setup-node to `v7.2.0` to remove the Node 20 action-runtime deprecation warning.
- Re-enabled the lint step in CI after clearing repository-wide findings.

## Features now present that older audit notes may still list as missing

The current tree includes a customer studio runner, multi-brand library, confirmed brand-knowledge layers, creative feedback/reuse controls, customer billing and invoice reconciliation, project intake and delivery/portal flows, support contact submission, and owner-console acquisition/pipeline tools. Older audit documents should not be treated as a current feature inventory without rechecking the implementation.

## Remaining work / not yet verified

1. **Live MFA validation:** the enrollment/challenge UI is implemented, but it still needs a real Supabase TOTP enrollment and sign-in test. Keep `ENFORCE_OWNER_MFA` disabled until the designated owner has enrolled and successfully verified a factor; otherwise console access can be locked out.
2. **Session inactivity:** server-side enforcement is present in the auth gate and migrations 0044/0049. Migration 0049 fixes an expired-session resurrection bug by retaining expired session keys as tombstones and requiring the stable Supabase `session_id` claim. It still needs to be applied to the live project and verified with a real 8-day idle-session test before setting `ENFORCE_IDLE_SESSION_TIMEOUT=true`.
3. **Live Supabase state:** the Supabase project configured by the repository was not available in the connected Supabase project list. The live schema, applied SQL scripts, RLS policies, storage buckets, redirect allow-list, and runtime secrets therefore remain unverified. Do not infer that checked-in SQL has been applied.
4. **Provider readiness:** Stripe, GoHighLevel, Gmail, Apify, LTX, fal.ai, and other integrations depend on runtime secrets and provider-side configuration. Those values are intentionally not committed and could not be verified from this repository review.
5. **Paid research workflow:** PR #1 adds an owner-only Apify run, durable dataset ingestion, exact-query caching/deduplication, a public-company review queue, editable company-name/domain verification, and manual prospect/contact/qualification steps. It remains unverified against a live provider until `APIFY_API_TOKEN` is configured and an actual Apify run is completed. Research does not send outreach.
6. **End-to-end coverage:** the automated suite is green, but it is not a full browser-level journey suite for signup, email confirmation/recovery, MFA, checkout, studio generation, portal approval, and refunds.
7. **Dependency housekeeping:** `npm ci` still prints a non-blocking deprecation warning for the unused-by-CI ESLint 9 development dependency. Oxlint is the active lint gate; upgrade/remove the ESLint toolchain only together with a regenerated lockfile.

## Guardrails observed

- Follow-on PR #1 adds migrations 0047–0049, but no migration has been applied to the live Supabase project.
- No service-role keys, Stripe secrets, or provider credentials were added to the repository.
- Database changes remain outside this code-only review until the correct Supabase project is connected and verified.


## Follow-on implementation status — PR #1

The continuation branch adds contracted studio access, Trinity DNA 4.0, private generated-media storage, the customer Business OS (migration 0047), paid public-research acquisition (migration 0048), and the seven-day idle-session tombstone fix (migration 0049). The PR includes a fresh-install SQL bundle and dedicated regression checks.

These migrations have not been applied to the live Supabase project. The connected project, production secrets, real Apify credentials, real LTX/fal.ai provider output, owner MFA enrollment, and seven-day server-enforced idle-session behavior still require staging/live verification. Do not describe the system as production-complete until those environment checks pass.
