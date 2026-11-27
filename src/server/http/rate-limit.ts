/**
 * In-memory token-bucket rate limiter. Good for a single instance; for multiple
 * instances, back this interface with Redis or the database.
 */
export interface BucketConfig {
  capacity: number;
  refillPerSecond: number;
}

export const LIMITS: Record<string, BucketConfig> = {
  auth: { capacity: 10, refillPerSecond: 10 / 60 },
  ai: { capacity: 20, refillPerSecond: 20 / 60 },
  write: { capacity: 120, refillPerSecond: 2 },
  default: { capacity: 300, refillPerSecond: 5 },
};

export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();

  constructor(private readonly limits: Record<string, BucketConfig> = LIMITS, private readonly now: () => number = Date.now) {}

  /** Returns seconds to wait, or 0 if the request is allowed. */
  take(bucket: string, key: string): number {
    const cfg = this.limits[bucket] ?? this.limits.default!;
    const id = `${bucket}:${key}`;
    const t = this.now();
    const b = this.buckets.get(id) ?? { tokens: cfg.capacity, at: t };
    b.tokens = Math.min(cfg.capacity, b.tokens + ((t - b.at) / 1000) * cfg.refillPerSecond);
    b.at = t;
    if (b.tokens < 1) {
      this.buckets.set(id, b);
      return Math.ceil((1 - b.tokens) / cfg.refillPerSecond);
    }
    b.tokens -= 1;
    this.buckets.set(id, b);
    if (this.buckets.size > 50_000) this.buckets.clear();
    return 0;
  }
}
