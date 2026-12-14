# Trinity HQ launch playbook

The owner command center at /console/dashboard now exposes a private HQ setup, active offer readiness, six proposed low-ticket pilots and fixed read-only provider probes. Set TRINITY_PLATFORM_OWNER_USER_ID in the server environment, apply migrations 0055–0056, open the private Trinity workspace and explicitly bind HQ. This is a one-time binding, not a tenant-wide setting. Do not bind a customer workspace.

## Commercial strategy
- First test: $27 personalized 7-Day Content Sprint. Follow with $49 Brand Opportunity Audit and $97 Product Launch Mini Kit; only expand after measured demand and contribution margin.
- Generic low-priced templates face inexpensive alternatives. Etsy's marketing and small business template listings contain many products under $10; HubSpot provides free marketing templates. The differentiation hypothesis is business-specific outputs and an upgrade into actual creative production or AI automation, not more generic prompts.
- Source references: https://www.etsy.com/market/small_business_marketing_toolkit and https://www.hubspot.com/resources/templates/content-creation.
- Prices in the pilot list are hypotheses. Existing commercial prices are read from the authoritative offers table; no public prices or live mappings are changed.
- Prepare inactive drafts in the existing catalogue editor, confirm the delivered scope, measure actual labor and inference, verify Stripe price mapping and sandbox checkout, verify paid project creation, quality review and release. The new workflow is NOT automatic digital-download fulfillment.
- Measure the first small cohort: visitor-to-paid conversion, payment fees, model cost, labor, refunds, support, and qualified upgrade interest. Scale only after verified repeatability.
- Existing approved outreach and scheduler remain in the daily operations and commercial draft panels. Do not bypass message approval or suppression.
- Instagram, YouTube and paid advertising need platform-authorized publishing/measurement adapters and explicit scopes; these are not live in this release.

## Release gates
Owner identity + workspace binding, green CI, correct production Supabase project, migrations 0055–0056, live provider read tests, separate webhook/checkout and worker tests. No claims of revenue guarantees or live social automation. Avoid moving the public repositories or deploying new services while production database identity remains unresolved.

Pilot cards and executive context now use exact workspace-scoped lifetime recorded payment and project aggregates. These are not attribution, margin, or customer counts; use the actual paid cohort and recorded delivery costs before scaling.
