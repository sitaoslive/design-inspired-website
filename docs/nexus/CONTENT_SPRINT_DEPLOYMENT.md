# $27 Content Sprint — staged rollout

Apply migrations 0057–0059 only after the production project and all preceding migrations are confirmed. Enable in a separate staging database with Stripe test credentials first. The product must be staged from HQ, have the exact $27 one-time Stripe price, verified delivery cost, deliverables and workflow, and be explicitly active.

Server configuration (never put keys in Git):
- TRINITY_PLATFORM_OWNER_USER_ID: designated platform owner, with HQ workspace bound.
- TRINITY_PUBLIC_ORIGIN: trusted HTTPS app origin (no path).
- STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET: matching environment credentials, signed webhook at /api/v1/webhooks/stripe.
- TRINITY_SPRINT_STRIPE_MODE: test or live, must match key and price.
- NEOKENS_API_KEY and approved model registry pricing; TRINITY_SPRINT_MODEL: exact Neokens model ID with verified token caps and pricing.
- TRINITY_SPRINT_MAX_COST_CENTS: owner-configured maximum reservation, 1–500 cents.
- TRINITY_SPRINT_WORKER_ENABLED=true: after bounded provider smoke testing. Existing authenticated NEXUS scheduled worker invokes sprint tick.
- TRINITY_ENABLE_CONTENT_SPRINT_CHECKOUT=true: only after worker heartbeat, sandbox end-to-end test, privacy/tax/refund review and actual quality/margin review.

Customer flow: sign in → Account → complete brief → Stripe Checkout → signed payment event → durable paid order → budget-reserved worker generation → structured seven-day plan → private account download. No browser needs to remain open. Test payments are excluded from the live payments table. Refunds revoke future access, not copies already downloaded. A timeout, bad schema or missing usage enters review, retaining the reservation. Do not replay ambiguous requests or manually release funds without checking provider billing.

No auto-publishing, images, videos or guaranteed marketing results are included in this product. Campaign labels are user-supplied attribution evidence, not causal ROI. A complete sandbox purchase, worker run, and refund still must be tested before enabling production. The deployment flag is disabled by default.
