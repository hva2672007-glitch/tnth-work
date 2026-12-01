/**
 * Giới hạn số lần đăng nhập trong bộ nhớ (ứng dụng chạy một container).
 * Mỗi lần thử được tính ngay từ đầu để nhiều request song song không cùng lọt qua.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();
const MAX_BUCKETS = 5000;

/** Ghi nhận một lần thử. Trả về 0 nếu được phép, ngược lại là số giây phải chờ. */
export function consumeAttempt(key: string, max: number, windowMs: number, now = Date.now()): number {
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_BUCKETS) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  if (bucket.count >= max) return Math.ceil((bucket.resetAt - now) / 1000);
  bucket.count++;
  return 0;
}

/** Trả lại một lượt (dùng cho bộ đếm theo IP khi đăng nhập thành công). */
export function releaseAttempt(key: string): void {
  const bucket = buckets.get(key);
  if (bucket && bucket.count > 0) bucket.count--;
}

export function clearAttempts(key: string): void {
  buckets.delete(key);
}

export function resetRateLimits(): void {
  buckets.clear();
}
