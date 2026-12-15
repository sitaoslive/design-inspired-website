# HQ automation activation and database reconciliation

## Database status
The authorized HQ Supabase project has the pre-existing baseline schema and all 28 incremental SQL files listed by the executive regression suite (0045–0051 and 0054–0074) applied successfully by the management connector. The connector assigns its own migration timestamps; the original filename is recorded as the migration name. Do not run a blind CLI migration push or mark baseline history as applied without checking schema parity. Reconcile the local and remote histories first. The additional trigger privilege hardening is recorded in docs/sql/hq_trigger_privilege_hardening.sql and in the remote migration history as trinity_hq_trigger_privilege_hardening.

A read-only database verification found 84 public tables with RLS enabled, all 19 required runtime tables present, and no auth users, workspaces or HQ bindings. Seven sensitive runtime tables were verified inaccessible for direct reads by anon and authenticated roles, and readable by service_role. This does not prove all RLS policies or server paths safe. The authenticated is_member helper is used in existing RLS policies; the platform-managed rls_auto_enable event trigger was not modified. Review remaining security advisories before launch.

## Owner setup
Create the verified owner's Auth account through the actual application or Supabase Auth administration. Use the resulting real UUID for TRINITY_PLATFORM_OWNER_USER_ID and the existing owner workspace provisioning and binding flow. Never create a fake auth identity or set ownership by an unverified email. No customer business or Art instance belongs in this project.

## Hosting configuration
In the private HQ deployment, configure matching SUPABASE_URL and VITE_SUPABASE_URL for the explicitly assigned project, TRINITY_EXPECTED_SUPABASE_PROJECT_REF, matching frontend publishable/anon key, server-only service role credential, trusted TRINITY_PUBLIC_ORIGIN and owner UUID. Verify the project's identity and auth redirect settings before switching any traffic. The original repository's Supabase config still points to a different project and is deliberately unchanged. Do not commit secrets or environment exports. Keep paid actions and auto-replies disabled until verified.

## n8n
Two credential-free templates are supplied in ops/n8n:
- hq-readiness.json: manual read-only preflight.
- hq-worker-scheduler.json: inactive five-minute schedule with an identity-checked preflight before the existing bounded NEXUS worker endpoint.

Use a compatible n8n version with HTTP Request 4.5 (or reconfigure and validate a supported node version). Import as JSON; replace the invalid hostname in every HTTP node with the verified HQ deployment origin. Set the expected project reference in Verify HQ readiness. Create a dedicated Header Auth credential in the HQ instance: header Authorization, value Bearer plus the server's TRINITY_CRON_SECRET. Select it in each HTTP node. Do not grant n8n database service-role access. Disable redirects and retries; do not bypass TLS checks. Verify that execution logging does not retain customer or secret data. Check the host's request timeout and ensure no second scheduler is running.

Run the manual preflight first. A 503, 401, wrong project reference or missing owner binding must stop activation. Verify an authorized zero-work or synthetic staging tick and inspect durable worker health, then activate the scheduled workflow only after the commercial switches and spending policies are reviewed. It calls the existing queue, not twenty independent workflows or a universal provider execution engine. The template has not been imported or run on the user's instance. No live provider action has been performed.

## Remaining gates
Three private repositories, migration-history reconciliation, full website parity, production environment setup, tested owner onboarding, n8n access and import, provider authorization, universal spending guard, independent Art infrastructure, and end-to-end CI and sandbox tests remain required.
