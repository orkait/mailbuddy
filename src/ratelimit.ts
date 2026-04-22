const WINDOW_MS = 60_000;
const MAX_FAILURES = 10;
const CLEANUP_THRESHOLD_MS = 300_000;

export interface RateLimitResult {
  blocked: boolean;
  fails: number;
  resetsAt: number;
}

export class RateLimiter {
  constructor(private db: D1Database) {}

  async check(ip: string, kind: string): Promise<RateLimitResult> {
    const now = Date.now();
    const windowStart = now - WINDOW_MS;

    const row = await this.db
      .prepare(`SELECT COUNT(*) as c FROM auth_failures WHERE ip = ? AND kind = ? AND ts > ?`)
      .bind(ip, kind, windowStart)
      .first<{ c: number }>();

    const fails = row?.c ?? 0;
    return {
      blocked: fails >= MAX_FAILURES,
      fails,
      resetsAt: now + WINDOW_MS,
    };
  }

  async recordFailure(ip: string, kind: string): Promise<void> {
    const now = Date.now();
    await this.db.prepare(`INSERT INTO auth_failures (ip, ts, kind) VALUES (?, ?, ?)`).bind(ip, now, kind).run();

    if (Math.random() < 0.05) {
      const cutoff = now - CLEANUP_THRESHOLD_MS;
      await this.db.prepare(`DELETE FROM auth_failures WHERE ts < ?`).bind(cutoff).run().catch(() => {});
    }
  }

  async clearSuccess(ip: string, kind: string): Promise<void> {
    await this.db.prepare(`DELETE FROM auth_failures WHERE ip = ? AND kind = ?`).bind(ip, kind).run().catch(() => {});
  }
}

export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ?? "unknown";
}
