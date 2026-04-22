import type { Env } from "./env";
import { KeyStore, isActive, type ApiKeyView } from "./keystore";
import { hasScope, type Scope } from "./scopes";
import { timingSafeEqual } from "./utils/crypto";

export function extractBearer(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}

export type AuthResult =
  | { ok: true; kind: "admin" }
  | { ok: true; kind: "api"; key: ApiKeyView }
  | { ok: false; error: string; status: number };

export async function authenticateAdmin(request: Request, env: Env): Promise<AuthResult> {
  if (!env.ADMIN_TOKEN) {
    return { ok: false, error: "Server misconfigured: ADMIN_TOKEN missing", status: 500 };
  }
  const token = extractBearer(request.headers.get("Authorization"));
  if (!token) return { ok: false, error: "Missing Authorization header (Bearer <ADMIN_TOKEN>)", status: 401 };
  if (!timingSafeEqual(token, env.ADMIN_TOKEN)) {
    return { ok: false, error: "Invalid admin token", status: 401 };
  }
  return { ok: true, kind: "admin" };
}

export async function authenticateCaller(
  request: Request,
  env: Env,
  requiredScope: Scope
): Promise<AuthResult> {
  const token = extractBearer(request.headers.get("Authorization"));
  if (!token) return { ok: false, error: "Missing Authorization header (Bearer <key>)", status: 401 };

  // Env-var fallback (bootstrap / rotation window). Wildcard scope only.
  if (env.MAILBUDDY_API_KEYS) {
    const envKeys = env.MAILBUDDY_API_KEYS.split(",").map((s) => s.trim()).filter(Boolean);
    for (const envKey of envKeys) {
      if (timingSafeEqual(token, envKey)) {
        return {
          ok: true,
          kind: "api",
          key: {
            id: "env-bootstrap",
            keyPrefix: envKey.slice(0, 12),
            name: "env-fallback",
            scopes: ["*"],
            createdAt: 0,
            lastUsedAt: null,
            expiresAt: null,
            revokedAt: null,
            createdBy: null,
          },
        };
      }
    }
  }

  // D1 lookup
  const store = new KeyStore(env.DB);
  const key = await store.findByRawKey(token);
  if (!key) return { ok: false, error: "Invalid API key", status: 401 };
  if (!isActive(key)) return { ok: false, error: "API key revoked or expired", status: 401 };
  if (!hasScope(key.scopes, requiredScope)) {
    return { ok: false, error: `Key missing required scope: ${requiredScope}`, status: 403 };
  }

  // Fire-and-forget touch (don't block response)
  store.touchLastUsed(key.id).catch(() => {});

  return { ok: true, kind: "api", key };
}
