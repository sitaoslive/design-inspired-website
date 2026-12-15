# Independent Trinity applications — cutover contract

## Preserve first

Canonical baseline: design-inspired-website main at 1b2547ab5c0c386ff81895d999dd23c43ff1e90d.
Independent Ad site baseline: video-showcase-website main at 9e967ba96db583306bd91c651617064d7db40d6c.
Both sources were public when checked. Do not put customer data, credentials or private knowledge in either source. Review history, rotate any exposed credentials, preserve assets and maintain a recoverable backup. Do not transfer Git history blindly.

## Provisioning

From the cutover branch run `node scripts/provision-isolated-repos.mjs` with GitHub CLI authenticated as `trinityaishop` (the Trinity AIM account), not the original source owner. Review output then run with `--apply`. This creates empty private repositories only, checks visibility, and refuses a different account or non-private target. No push, deployment, billing or data migration takes place. Configure independent repository access and protected main branches before code import.

| Destination | Owns | Must exclude |
| --- | --- | --- |
| `trinityaishop/trinity-hq` | Personal executive memory, NEXUS growth, approved commercial catalogue, sales, own marketing, public site funnel integration | Art records and client credentials |
| `trinityaishop/trinity-art` | Private art dashboard, approved catalogue and knowledge, collector CRM, reservations, orders, fulfillment | HQ owner memory and other clients |
| `trinityaishop/trinity-factory` | Versioned reusable engines, templates, provisioning, configuration contracts and tests | Real business knowledge, customer records, shared service-role keys |

Keep the public website accessible through the existing host until cutover is tested. A single brand does not imply a shared private database. Extract reviewed source by dependency closure, not directory name alone. Factory exports versioned packages; pin versions in each consumer. Regenerate route trees and database types per app, remove unauthorized routes and workers, and test the resulting dependency graph. Never copy production environment files or database dumps to Git.

## Current source evidence

- Main includes the split homepage and /ai, /ad, /create routes from 17972fe2.
- HQ receiver from 74f2f4a6 and Ad sender from fbda8ebe implement signed enquiry handoff. Live delivery, asset parity and final site cutover remain unverified.
- Revenue recovery from cf724459 and inference reservations from fe54e632 are foundations, not authorization for every spend path.
- Catalogue from 68a54158 is private pilot data scoped by customer and agent; it is not a transactional store or full tenant boundary.
- The negotiated quote policy in this branch is pure eligibility logic, not wired to live sales. All inputs must come from server-verified, versioned records. Price and fully loaded per-unit cost use the same currency and minor-unit convention. Reservations and authorization are still required.

## Release sequence and evidence

1. Confirm all three private targets and source backup; audit secrets and licenses.
2. Capture a page/asset/interaction inventory of both sites. Validate routes, redirects, mobile UX, metadata and enquiry attribution. Test signed bridge with a synthetic request, wrong signature, timeout, and replay; assert one durable record.
3. Extract shared engines into Factory and separately build HQ and Art. Verify clean install, generated types, lint, unit/integration tests, and route-level denial tests.
4. Provision separate staging and production databases, service identities, credentials, deployment origins and worker secrets. Use owner-approved project references and existing preflight; never silently switch a project.
5. Commercial policy: use verified catalogue, versioned discount and margin limits, opt-out and communication rules. Reserve capacity transactionally, bind quotes to immutable terms, expire reservations, prevent duplicate checkout, and release only after authoritative payment state.
6. Spending policy: all paid paths require durable atomic holds, per-business and per-provider caps, currency-aware ledger, idempotency keys, bounded retries, reconciliation of uncertain charges and emergency stop. Existing inference protection is not universal.
7. Integrations: use separate scoped credentials. Test CRM deduplication; payment signature, duplicate and reordered events; subscription renewal and refunds; stock races; fulfillment retries and tracking; social publishing; ad account and budget limits. Windsor read analytics is not publication permission.
8. Deploy independently only after each test and permission check passes. Keep previous site serving traffic until rollback and smoke tests are confirmed. No live customer charges, messages, invitations, publication or spend during migration verification.

Production remains blocked until database access, provider authorization, and target isolation have been verified. The branch is not a completed deployment or a migration of either original site.

## Separate infrastructure assignment preflight

Keep a non-secret assignment registry locally or in the private Factory administration system. Each row identifies a business, its role (hq, art, client), environment (production or staging), Supabase project reference, HTTPS n8n origin, n8n account reference, HTTPS deployment origin and dedicated credential namespace. The precise fields are defined by packages/trinity-core/src/business-assignment.ts. Never store actual keys or customer information in this registry.

Run `node --experimental-strip-types scripts/check-business-assignments.mjs /path/to/private-registry.json` on Node 22+. It checks configuration consistency and refuses repeated Supabase projects, repeated n8n account identities, repeated deployment origins, repeated credential namespaces and duplicate assignments. An eligible result is not proof that a provider account exists or that credentials are valid. No client deployment is provisioned by this check. Verify provider identities and permissions separately before activating any new client.

The HQ website's native inquiry handler and the original Ad website's signed receiver both now require the dedicated HQ role, matching project identity and verified owner/workspace. They do not accept inquiries into Art or Factory. Until the new HQ is configured, preserve the original live Ad funnel and its saved enquiries. Both originals must continue serving their current traffic until the reviewed, privately deployed replacement passes visual and integration checks.
