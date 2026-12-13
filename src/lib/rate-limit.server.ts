import type { SupabaseClient } from "@supabase/supabase-js";
import { checkRateLimit } from "./rate-limit";

/**
 * Distributed Postgres-backed rate limiter for stateless edge workers.
 * Falls back to in-memory sliding window if `check_rate_limit_bucket` RPC is not yet deployed.
 */
export async function checkRateLimitEdge(
  db: SupabaseClient,
  key: string,
  limitPerMinute: number,
): Promise<{ allowed: boolean }> {
  try {
    const { data, error } = await db.rpc("check_rate_limit_bucket", {
      p_key: key,
      p_limit: limitPerMinute,
      p_window_sec: 60,
    });
    if (error || typeof data !== "boolean") {
      return { allowed: checkRateLimit(key, limitPerMinute).allowed };
    }
    return { allowed: data };
  } catch {
    return { allowed: checkRateLimit(key, limitPerMinute).allowed };
  }
}
