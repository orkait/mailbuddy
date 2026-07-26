export function parseOrigins(raw: string): string[] {
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

/**
 * Strict mode: if Origin is present but not allowlisted -> no CORS headers (browser will block).
 * No Origin header (server-to-server / curl) -> no CORS headers needed.
 * Origin in allowlist -> reflect it.
 */
export function corsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  const base: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };

  if (origin && allowed.includes(origin)) {
    return { ...base, "Access-Control-Allow-Origin": origin };
  }

  return base;
}

export function isOriginForbidden(origin: string | null, allowed: string[]): boolean {
  return origin !== null && !allowed.includes(origin);
}

export function preflight(headers: Record<string, string>): Response {
  return new Response(null, { status: 204, headers });
}
