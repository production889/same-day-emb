import "server-only";

/**
 * Small in-memory rate limiter. It resets when the server restarts and does
 * not work across several servers, so it is for local testing only. Replace
 * with a shared store (and a bot check) before launch.
 */
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const recent = new Map<string, number[]>();

  return function isOverLimit(key: string, now: number = Date.now()): boolean {
    if (recent.size > 10_000) recent.clear();
    const times = (recent.get(key) ?? []).filter((time) => now - time < windowMs);
    const limited = times.length >= maxRequests;
    if (!limited) times.push(now);
    recent.set(key, times);
    return limited;
  };
}

export function clientKey(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}
