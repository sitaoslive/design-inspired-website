import type { SupabaseClient } from "@supabase/supabase-js";

interface RateLimitRpcClient {
  rpc: (
    fn: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

/**
 * Distributed Postgres-backed rate limiter for stateless edge workers.
 * Fails closed when the distributed limiter is unavailable.
 */
export async function checkRateLimitEdge(
  db: SupabaseClient | RateLimitRpcClient,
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
      return { allowed: false };
    }
    return { allowed: data };
  } catch {
    return { allowed: false };
  }
}
