# TrinityAIStudio — Persistent Memory

> This file stores project-specific memory for **TrinityAIStudio** only. It is automatically loaded via `GEMINI.md` and updated as the project evolves so the agent improves every session.

## Project Identity
- **Name**: TrinityAIStudio
- **Source Repo**: `https://github.com/sitaoslive/design-inspired-website.git` (branch `main`)
- **Status**: Standalone independent project — completely detached from Lovable.
- **Isolation**: Strictly standalone. Never mix with any other project.

## User Preferences & Working Style
- Keep `TrinityAIStudio` 100% isolated from all other projects.
- Completely detached from Lovable (build config, AI gateway, asset proxy, and repo rules).
- Supabase PostgreSQL (`@supabase/supabase-js`) is the sole database — no Drizzle ORM, no secondary DBs.

## Architecture & Decisions
- **Stack**: TanStack Start (`@tanstack/react-start`, `@tanstack/react-router`), React 19, TypeScript (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), Vite 8 (standalone `vite.config.ts` + Nitro/Cloudflare preset), Tailwind CSS v4, Radix UI / shadcn components, Supabase (`@supabase/supabase-js`), Vitest, oxlint, Prettier, npm.
- **Key Scripts**: `dev` (`vite dev`), `build` (`vite build`), `lint` (`oxlint`), `format` (`prettier --write .`), `test` (`vitest run`).
- **AI Gateway**: `src/services/ai-gateway.server.ts` / `neokens.server.ts` / `trinity-intelligence.server.ts` (Neokens V2 primary, optional OpenAI/Anthropic fallback).
- **Database & Migrations**: Supabase migrations live in `supabase/migrations/` (`20260101000000`–`20260101000043`) with full verification/regression copies in `docs/sql/`.
- **Assets**: Self-hosted local `.jpg` photography under `public/assets/` referenced by `src/assets/*.jpg.asset.json`.

## Lessons Learned & Improvements
- On Windows PowerShell, `npm.ps1` / `npx.ps1` are blocked by execution policy; always invoke `npm.cmd` / `npx.cmd`.
- `oxlint.config.ts` enforces `no-unsafe-type-assertion` (zero `as` casts), `max-lines: 600`, `no-restricted-imports` (`server-only` banned — use `*.server.ts`), and `react-hooks/exhaustive-deps`.
- Server modules run on Cloudflare Workers (`nitro` preset): prefer Web APIs (`src/lib/base64.server.ts`, `src/lib/http.server.ts`) over Node `Buffer`.
- All Console routes live under `src/routes/_authenticated/console/*` (separated from customer `/account`), server functions in `src/lib/console*.server.ts` + `console.functions.ts`, pure domain logic in `src/domain/*`, and webhooks under `src/routes/api/v1/webhooks/*`.
