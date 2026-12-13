# Cache Engine
Multi-layer workspace-isolated caching:
- **L1:** In-memory TTL map (`model-router.server.ts`).
- **L2/L3:** Persistent `public.model_response_cache` + `public.ai_cache_metadata` keyed by `${workspaceId}:${cacheKey}` with `expires_at`, `hit_count`, and `estimated_savings_cents`.
- **Manual Clear:** `clearWorkspaceAiCacheFn` clears only the caller's workspace cache. Financial, auth, and security decisions are never cached.
