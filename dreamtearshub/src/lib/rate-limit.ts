type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function sweep(now: number) {
  if (buckets.size < 5000) return;
  for (const [key, b] of buckets) if (b.resetAt <= now) buckets.delete(key);
}

/** In-memory fixed window counter; the app runs as a single process. */
export function isLimited(key: string, max: number) {
  const b = buckets.get(key);
  return Boolean(b && b.resetAt > Date.now() && b.count >= max);
}

export function hit(key: string, windowMs: number) {
  const now = Date.now();
  sweep(now);
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) buckets.set(key, { count: 1, resetAt: now + windowMs });
  else b.count++;
}

export function reset(key: string) {
  buckets.delete(key);
}

export function retryAfterMinutes(key: string) {
  const b = buckets.get(key);
  return b ? Math.max(1, Math.ceil((b.resetAt - Date.now()) / 60000)) : 0;
}
