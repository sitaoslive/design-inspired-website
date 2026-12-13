# Cost Optimisation Report — Trinity AI

**Scope:** `src/services/model-router.server.ts`, `src/lib/plan.server.ts`, `src/lib/console-queue.server.ts`.

## Findings
1. **`createPlan()` Bypasses `model-router.server.ts` (HIGH):** `src/lib/plan.server.ts` calls `streamResponse` directly with `openai/gpt-6.1-sol` and does not log usage to `model_usage_logs` or check cache.
2. **No Pre-Execution Cost Estimate or Hard Budget Cap (HIGH):** `demo.generate` (video/image generation) and `runRoutedTextTask` do not surface an estimated USD cost before execution or enforce a configurable monthly workspace spend cap.
3. **Transient Memory Cache (HIGH):** `RESPONSE_CACHE` in `model-router.server.ts` is lost on Worker recycle; persisting deterministic prompt hashes in a `model_response_cache` table (with TTL) enables real cross-request cache hits.
4. **No Context Compression for Company Brain (MEDIUM):** `generateTrinityCeoBriefing` slices each entry to 300 chars and takes 12 rows; tag/category-filtered retrieval reduces input tokens while improving relevance.
5. **Honest Reporting Guarantee:** `model_usage_logs` currently records *estimated* cents (`estimated_cost_usd_cents`) based on `Math.ceil(chars / 4)` until provider usage metadata (`usage.input_tokens`, `usage.output_tokens`) is extracted from gateway/provider responses. Update `runRoutedTextTask` to capture actual token counts when returned by the stream.
