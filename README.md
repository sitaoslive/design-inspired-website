# Trinity

**Intelligence that works. Creativity that moves people.**

Trinity is one connected company with two complementary divisions:

- **Trinity AI** builds business-specific AI agents, intelligent workflows and connected operating systems.
- **Trinity Ad** brings human-led strategy, brand reinvention, advertising, websites and creative direction.

Customers can work with either division independently or combine them in a Brand-to-Agent engagement: Trinity Ad defines the business strategy, brand language and customer experience; Trinity AI turns that approved intelligence into agents and systems.

## Public experience

| Route | Purpose |
| --- | --- |
| `/` | Cinematic split landing page for Trinity AI and Trinity Ad |
| `/ai` | Business AI systems and agent subscriptions |
| `/agents` | Sales, booking and customer-experience agent blueprints |
| `/ad` | Trinity Ad creative studio, services, portfolio and offers |
| `/studios` | Specialist AI creative-production studios |
| `/create` | Preserved AI creative-production homepage |
| `/pricing` | Creative-production subscription plans |
| `/contact` | Unified enquiry intake for both divisions |
| `/account` | Authenticated customer Business OS and account settings |
| `/studio` | Authenticated creative-production workspace |

The authenticated `/studio` route is intentionally distinct from the public Trinity Ad page at `/ad`.

## Platform architecture

- **NEXUS** plans and coordinates allowlisted capabilities, budget estimates, approvals and provider execution.
- **MUSE** is the single customer-facing business assistant. It works from verified customer context and creates internal tasks or approval-gated actions.
- **Trinity DNA** stores approved brand and business context.
- **Creative Studios** provide specialist image, video, website and campaign production workflows.
- **Shared platform services** handle authentication, workspace isolation, billing, credits, integrations, private media and audit events.

Customer Business OS data is user-scoped. Server functions verify the customer's Supabase access token and apply explicit user filters. Service-role access is server-only. External actions are not claimed as completed unless a verified integration callback confirms the result.

## Commercial product families

1. **Business AI agents** — managed implementations and recurring subscriptions, scoped by agent count, channels, monthly usage, integrations and support.
2. **Creative production subscriptions** — monthly credits and access to specialist AI studios.
3. **Trinity Ad services** — WOW Preview, WOW Reel, Campaign Pack, Content Engine, brand reinvention, cinematic websites and complete brand launches.

Business AI agent subscriptions and creative-production plans are separate products and must remain separate in catalogue, checkout, entitlements and reporting. Do not promise unlimited AI usage.

## Development

Requirements: Node.js 22 and npm.

```sh
git clone https://github.com/sitaoslive/design-inspired-website.git
cd design-inspired-website
npm ci
npm run dev
```

Before opening or updating a pull request:

```sh
npm run lint
npx prettier --check src/
npx tsc --noEmit
npm run test
npm run build
```

## Environment and security

1. Copy `.env.example` to `.env` for local development.
2. Keep provider credentials, service-role keys, webhook secrets and tokens in the deployment secret manager.
3. Never commit `.env`, credentials, private customer data or provider response payloads.
4. Apply Supabase migrations in order in a staging project first.
5. Verify RLS, grants, auth/session enforcement, billing webhooks, usage metering and tenant isolation before enabling customer access.
6. Treat a provider request as pending until its completion callback or result endpoint verifies success.

## Repository consolidation

This repository is the canonical application. The former `trinityaishop/video-showcase-website` remains a reference source until its remaining bilingual, project-intake, booking, legal, analytics and case-study behaviours have been migrated and verified. Do not delete the source repository or switch the production domain until staging acceptance and deployment configuration are complete.
