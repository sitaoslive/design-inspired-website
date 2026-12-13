# Customer Experience Audit — Trinity AI

**Scope:** Public marketing funnel, `/start` AI Creative Director, `/pricing`, `/auth`, `/account` Customer Workspace, and `/portal/$token`.

## Current Journey Assessment
- **Registration & Login (`/auth`)**: Clean email/password signup & sign-in with `?plan=` query param preservation. *Gap:* No magic-link option, no password reset UI, and no post-signup onboarding wizard (Brand DNA setup).
- **Onboarding & Brand DNA**: Currently **missing** as a persisted entity. `faqs` and `site-content.ts` promise "Trinity DNA" (audience, tone, colours, references), and `PlanBuilder` accepts one-off uploaded references, but there is no saved `brand_dna` profile reused across studios.
- **Project Planner (`/start`)**: Excellent UX—4-step form, file/image reference upload (up to 4MB, PNG/JPG/WEBP/TXT/MD), strict best-fit studio matching, and "Save to My Projects" button. *Gap:* Requires manual click to save; unauthenticated users who click "Save to My Projects" are sent to `/auth` and lose their generated plan in React state unless persisted to `sessionStorage` before redirect.
- **Customer Dashboard (`/account`)**: Now supports plan switching (`Spark`, `Director`, `Studio`), manual project creation, deleting projects, and toggling studio progress (`Not started` → `In progress` → `Completed`). *Gap:* No credit balance meter, no Brand DNA editor, no asset library, and no direct launch button into each studio's generator.
- **Support & Error States**: `/contact` is informational only ("Accounts are opening soon") with no contact form submission; error states are clear but lack inline retry/support links.

## Prioritized Improvements
1. **Persist Pending Plan Across `/auth` Redirect (HIGH):** Save generated plan to `sessionStorage` when an unauthenticated user clicks "Save to My Projects", then auto-save to `customer_projects` on sign-in.
2. **Trinity DNA Profile Onboarding (HIGH):** Add a `brand_dna` table + guided 3-step onboarding card in `/account` so every studio automatically inherits brand colors, tone, and audience.
3. **Interactive Contact / Support Form (MEDIUM):** Wire `/contact` to store inquiries and notify the owner via Telegram/Console.
4. **Password Reset & Magic Link Auth (MEDIUM):** Add "Forgot password" and magic-link sign-in on `/auth`.
