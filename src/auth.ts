import type { Env } from "./env";

export function parseApiKeys(raw: string): Set<string> {
  return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
}

export function extractBearer(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}

export function authenticate(request: Request, env: Env): { ok: true } | { ok: false; error: string; status: number } {
  const keys = parseApiKeys(env.MAILBUDDY_API_KEYS ?? "");
  if (keys.size === 0) {
    return { ok: false, error: "Server misconfigured: no API keys registered", status: 500 };
  }

  const token = extractBearer(request.headers.get("Authorization"));
  if (!token) {
    return { ok: false, error: "Missing Authorization header (Bearer <key>)", status: 401 };
  }

  if (!keys.has(token)) {
    return { ok: false, error: "Invalid API key", status: 401 };
  }

  return { ok: true };
}
