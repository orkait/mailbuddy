import type { Env } from "./env";
import { KeyStore, isActive, type ApiKeyView } from "./keystore";
import { hasScope, type Scope } from "./scopes";
import { timingSafeEqual } from "./utils/crypto";
import { RateLimiter, clientIp } from "./ratelimit";

export { ApiKeyView };

const RATE_LIMIT_KIND_ADMIN = "admin";
const RATE_LIMIT_KIND_CALLER = "caller";

export function extractBearer(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}

export type AdminAuthResult =
  | { ok: true; kind: "admin"; ip: string }
  | { ok: false; error: string; status: number };

export type CallerAuthResult =
  | { ok: true; kind: "api"; key: ApiKeyView; ip: string }
  | { ok: false; error: string; status: number };

export async function authenticateAdmin(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<AdminAuthResult> {
  const ip = clientIp(request);
  const limiter = new RateLimiter(env.DB);

  if (!env.ADMIN_TOKEN) {
    return { ok: false, error: "Server misconfigured: ADMIN_TOKEN missing", status: 500 };
  }

  const token = extractBearer(request.headers.get("Authorization"));
  if (token && timingSafeEqual(token, env.ADMIN_TOKEN)) {
    ctx.waitUntil(limiter.clearSuccess(ip, RATE_LIMIT_KIND_ADMIN).catch(() => {}));
    return { ok: true, kind: "admin", ip };
  }

  const rl = await limiter.check(ip, RATE_LIMIT_KIND_ADMIN);
  if (rl.blocked) {
    return { ok: false, error: "Too many failed auth attempts, try again later", status: 429 };
  }

  await limiter.recordFailure(ip, RATE_LIMIT_KIND_ADMIN);
  if (!token) return { ok: false, error: "Missing Authorization header (Bearer <ADMIN_TOKEN>)", status: 401 };
  return { ok: false, error: "Invalid admin token", status: 401 };
}

export async function authenticateCaller(
  request: Request,
  env: Env,
  requiredScope: Scope,
  ctx: ExecutionContext
): Promise<CallerAuthResult> {
  const ip = clientIp(request);
  const limiter = new RateLimiter(env.DB);
  const store = new KeyStore(env.DB);

  const token = extractBearer(request.headers.get("Authorization"));

  if (token) {
    const key = await store.findByRawKey(token);
    if (key) {
      if (!isActive(key)) {
        return { ok: false, error: "API key revoked or expired", status: 401 };
      }
      if (!hasScope(key.scopes, requiredScope)) {
        return { ok: false, error: `Key missing required scope: ${requiredScope}`, status: 403 };
      }
      ctx.waitUntil(limiter.clearSuccess(ip, RATE_LIMIT_KIND_CALLER).catch(() => {}));
      ctx.waitUntil(store.touchLastUsed(key.id).catch(() => {}));
      return { ok: true, kind: "api", key, ip };
    }
  }

  // Authentication failed. Enforce brute-force protection.
  const rl = await limiter.check(ip, RATE_LIMIT_KIND_CALLER);
  if (rl.blocked) {
    return { ok: false, error: "Too many failed auth attempts, try again later", status: 429 };
  }
  await limiter.recordFailure(ip, RATE_LIMIT_KIND_CALLER);

  if (!token) return { ok: false, error: "Missing Authorization header (Bearer <key>)", status: 401 };
  return { ok: false, error: "Invalid API key", status: 401 };
}
