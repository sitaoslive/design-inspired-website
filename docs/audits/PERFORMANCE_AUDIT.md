# Performance Audit — Trinity AI

**Scope:** Bundle sizes, SSR/Nitro build, database queries, asset loading, and Realtime subscriptions.

## Observed Build Metrics (`vite build`)
- Client main bundle: `index-*.js` (~307 kB raw / ~96 kB gzip), `client-*.js` (~224 kB raw / ~58 kB gzip), CSS `styles-*.css` (~93 kB raw / ~15 kB gzip). Route-level code splitting is active across all marketing, console, and portal routes.

## Findings & Optimizations
1. **Unbounded Prospect & Metric Queries (MEDIUM):** `listProspects()` in `console-prospects.server.ts` uses `.limit(200)` without cursor/offset pagination, and fetches all `qualification_scores` for the workspace. Add cursor pagination and filter scores by returned `prospectIds`.
2. **N+1 Signed URL Generation in `listQueueItems` & `getPortalProjectByToken` (MEDIUM):** Each queue item/deliverable awaits `createSignedUrl` sequentially or per item. Batch via `createSignedUrls(paths, 3600)` in one Supabase Storage RPC call.
3. **Dashboard Polling vs. On-Demand Refresh (LOW):** `console/route.tsx` polls `fetchConsoleHeaderFn` every 30s (`refetchInterval: 30_000`) while `queue.tsx` also subscribes to Realtime. Combine into a single shared Realtime subscription for `prospects` + `messages` + `demos` to eliminate redundant 30s polling.
4. **In-Memory Cache Reset on Edge Cold Starts (HIGH):** Move `RESPONSE_CACHE` in `model-router.server.ts` to Supabase/KV so cached CEO briefings and scoring results survive cold starts.
