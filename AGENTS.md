# Trinity AI Studio — Engineering Guidelines

## Architecture & Database
- **Single Database:** Supabase PostgreSQL (`@supabase/supabase-js`) is the sole database. Migrations live in `supabase/migrations/` (and verification copies/regression tests in `docs/sql/`).
- **AI Gateway:** Route server-side model calls through `src/services/ai-gateway.server.ts` / `src/services/neokens.server.ts` / `src/services/trinity-intelligence.server.ts` (Neokens V2 primary with optional OpenAI/Anthropic fallback). Keep all provider API keys strictly server-side.
- **Secrets:** Never commit `.env` or secret values to the repository.

## Linting

The `lint` script runs Oxlint with the rules in `oxlint.config.ts`.
Run it after changing code and fix each finding in the code: do not disable a
rule, add an ignore or add a cast. Fix type errors first.

Common findings:

- Unhandled promise: `await` it, return it or give it a `.catch()`. Use `void`
  only when a failure needs no handling.
- `as` cast: check the value instead.
- `sort()` or `reverse()`: use `toSorted()` or `toReversed()`.
- Impure render: read the clock, random values and refs in an effect or a
  handler.
- Component defined inside a component: move it to module level.
- File over 600 lines: move a component, hook or helper into its own file.

## Project rules
- Public site copy and lists live in `src/lib/site-content.ts`; pages read from it — one place to edit content.
- Shared marketing UI lives in `src/components/site/`; header/footer wrap the Outlet in `__root.tsx`.
- Plan prices are not fixed permanently in code; plan CTAs lead to contact or owner-configured plans until pricing updates.
- Studio matching extends the existing planner and validates the model's best-fit choice against the shared studio catalog, so recommendations cannot invent a studio.
