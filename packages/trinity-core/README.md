# Trinity Core

This private source package contains four deterministic business policies: quote eligibility, checkout economics, independent release review, and infrastructure assignments. It does not contain customer records, credentials, provider calls, database access or application routes.

Run `npm test` using Node 22.16 or newer. The package uses native TypeScript stripping and has no installed runtime dependencies. Existing application imports still share the same implementation. The policy checks never grant authority to execute actions.

From the source checkout, `node scripts/export-factory-core.mjs <new-directory>` exports only the explicit package file allowlist from the current committed revision, runs its independent tests and records file hashes. The export is a reviewed policy foundation, not a complete client provisioning application. Import it only into a verified private Factory repository; configure versioned private distribution after review.
