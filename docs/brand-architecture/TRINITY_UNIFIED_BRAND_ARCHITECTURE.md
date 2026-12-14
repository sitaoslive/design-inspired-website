# Trinity unified brand, product and website architecture

**Status:** implementation baseline  
**Canonical repository:** \`sitaoslive/design-inspired-website\`  
**Public domain target:** \`trinityai.studio\`

## The company

Trinity is one company with two complementary divisions:

- **Trinity AI** — business AI agents, intelligent workflows, integrations and operating systems.
- **Trinity Ad** — human-led creative intelligence: positioning, brand reinvention, advertising, websites, campaigns and creative direction.

The shared promise is: **Intelligence that works. Creativity that moves people.**

The divisions can be purchased independently. The combined proposition is the Brand-to-Agent System: Trinity Ad defines the strategy, story, customer experience and brand intelligence; Trinity AI translates the approved blueprint into agents and connected workflows.

## Public route map

| Route | Purpose | Commercial action |
|---|---|---|
| \`/\` | Cinematic split landing page | Choose Trinity AI or Trinity Ad |
| \`/ai\` | Business AI systems overview | Request an agent blueprint |
| \`/agents\` | Agent blueprint catalogue | Configure an agent |
| \`/ad\` | Trinity Ad creative studio | Start a creative project |
| \`/studios\` | Existing specialist AI production studios | Explore production capabilities |
| \`/create\` | Preserved original AI creative-production homepage | Brief the Creative Director |
| \`/pricing\` | AI creative-production subscriptions | Select a production plan |
| \`/contact\` | Unified enquiry intake | Route enquiry to the right division |

The authenticated \`/studio\` route remains reserved for the customer workspace. It must not be overwritten by the public Trinity Ad route.

## Product architecture

### Trinity AI

1. Ready-to-configure agent blueprints: Sales Concierge, Lead & Booking Agent and Customer Experience Agent.
2. Managed implementation: current published starting point is $1,500 setup and $149/month ongoing care, subject to scope confirmation.
3. Agent subscriptions: package by agent count, channels, monthly usage, integrations and support. Never advertise unlimited usage without a defined and funded allowance.
4. Custom systems: multi-agent workflows, CRM, calendars, catalogues and business-specific integrations.

The public catalogue is an enquiry and qualification experience. It does not claim that self-service agent provisioning is live until runtime provisioning, tenant isolation, usage metering, subscription entitlements, billing and deployment have passed end-to-end acceptance tests.

### Trinity Ad

- Free WOW Preview.
- WOW Reel from $497.
- Campaign Pack from $1,490.
- Content Engine from $1,190/month.
- Brand reinvention from $2,500.
- Cinematic website from $3,500.
- Brand Launch from $7,500.

These are starting prices from the existing commercial offer sheet. Final scope and deliverables are confirmed during discovery.

### Existing creative-production subscriptions

Spark, Director and Studio remain subscriptions for AI creative production credits and access to specialist creative studios. They are not business AI agent subscriptions. The pricing page explicitly separates these product families.

## Shared platform

Both divisions share the canonical application and infrastructure:

- Customer identity and workspace model.
- Billing and subscription ledger.
- CRM and enquiry attribution.
- Brand DNA and customer context.
- Integration registry and secrets management.
- Analytics, audit events and support.
- NEXUS orchestration and TRINITY executive assistance.

Commercial products remain separate in the catalogue, entitlements and reporting. An agent subscription must not accidentally grant creative-production credits, and a creative plan must not grant agent runtime access.

## Experience principles

1. The split landing page makes the two choices obvious in under five seconds.
2. Trinity AI sells business outcomes and agent subscriptions, not model names.
3. Trinity Ad sells transformation, taste and storytelling, not a list of AI tools.
4. Every cross-sell explains the practical benefit of the other division.
5. No unverified testimonials, client logos, performance claims or live-system states.
6. Mobile layout is a deliberate vertical experience, not a compressed desktop layout.
7. Motion respects \`prefers-reduced-motion\`; all primary actions remain keyboard accessible.
8. Forms state what happens next and route enquiries with a clear topic.

## Technical acceptance criteria

### Public experience

- \`/\`, \`/ai\`, \`/agents\`, \`/ad\` and \`/create\` resolve directly and render after refresh.
- Each public route has a unique title, description, canonical and social metadata.
- Header, mobile menu, footer and cross-division links work on every public route.
- Images have meaningful alt text, lazy loading below the fold and responsive crop behaviour.
- Reduced-motion mode removes non-essential movement.
- No layout overflow at 360px, 768px, 1024px and 1440px widths.

### Commercial and operational integrity

- Agent pricing is scoped before a customer is charged.
- Subscription checkout creates the correct product entitlement.
- Renewal, failed payment, cancellation, refund and credit reversal are idempotent.
- Agent runtime requests enforce workspace, plan, usage and permission boundaries.
- Customer knowledge is tenant-isolated and never used across workspaces.
- Tool execution is allowlisted; high-impact actions require approval.
- Human handoff is available for exceptions and sensitive decisions.
- All public enquiries are attributed to the correct division and offer.

### Release gates

A green TypeScript check alone is not a production release. The unified site must also pass lint, formatting, unit tests, production build, route smoke tests, accessibility checks, security checks and staging checkout/onboarding tests. Live production secrets, DNS and deployment settings must be verified in the deployment environment, not guessed or committed to the repository.

## Migration notes

The original \`trinityaishop/video-showcase-website\` remains the source reference during migration. Its core brand story, services, portfolio direction, offer ladder and founder positioning have been represented in the new \`/ad\` experience. The old repository should not be deleted until all required project intake, case-study, booking, bilingual, legal and analytics behaviours have been explicitly migrated and verified.

The original creative-production homepage is preserved at \`/create\`; the customer workspace remains at \`/studio\`. This avoids destructive route collisions.
