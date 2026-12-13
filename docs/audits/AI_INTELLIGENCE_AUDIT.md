# AI Intelligence Audit — Trinity AI

**Scope:** `src/lib/plan.server.ts`, `src/services/model-router.server.ts`, `src/generated/ai-gateway/models.d.ts`.

## Current Architecture
- **In-App LLM Calls:** Routed through `@lovable.dev/ai-gateway` (`streamResponse`) in `plan.server.ts` (`openai/gpt-6.1-sol` with strict JSON schema) and `model-router.server.ts` (`openai/gpt-5.4-nano` for `fast_cheap`, `openai/gpt-6.1-sol` for `balanced`/`high_reasoning`).
- **Media/Scraping Routes:** Defined in `TASK_ROUTES` (`fal_ai` for `media_image`, `ltx_studio` for `media_video`, `apify` for `scrape`).

## Findings & Gaps
1. **Static Tier Mapping Without Fallback (HIGH):** `selectModelRoute(tier)` returns a single hardcoded model per tier. If `openai/gpt-6.1-sol` returns a `RateLimitError` or `GatewayError`, there is no automatic fallback to an alternate model (e.g. `openai/gpt-5.4` or `anthropic/claude-sonnet-4` if supported by gateway).
2. **Model Usage Logging Not Wired in `plan.server.ts` (MEDIUM):** `createPlan()` calls `streamResponse` directly instead of `runRoutedTextTask`, so `/start` planner token usage and cost are not logged to `model_usage_logs`.
3. **No Quality Evaluation / Benchmark Loop (MEDIUM):** `model_usage_logs` tracks `estimated_cost_usd_cents` and `latency_ms`, but lacks a `quality_score` or user-feedback signal to compare model performance across real outputs.
4. **No Pre-Execution Cost Estimate or Budget Cap (HIGH):** Expensive jobs (`demo.generate`, `media_video`, `media_image`) do not compute or display a pre-flight cost estimate or check a per-workspace monthly AI spend cap before dispatching.
