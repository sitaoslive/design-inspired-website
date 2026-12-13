// Simple sliding-window in-memory rate limiter per IP + route key.

interface Bucket {
  count: number;
  resetAt: number;
}

const BUCKETS = new Map<string, Bucket>();

export function checkRateLimit(
  key: string,
  limitPerMinute: number,
  nowMs = Date.now(),
): { allowed: boolean; remaining: number } {
  const windowMs = 60_000;
  const existing = BUCKETS.get(key);

  if (!existing || existing.resetAt <= nowMs) {
    BUCKETS.set(key, { count: 1, resetAt: nowMs + windowMs });
    return { allowed: true, remaining: limitPerMinute - 1 };
  }

  if (existing.count >= limitPerMinute) {
    return { allowed: false, remaining: 0 };
  }

  existing.count += 1;
  return { allowed: true, remaining: limitPerMinute - existing.count };
}
