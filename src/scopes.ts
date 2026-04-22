export const SCOPES = {
  TRANSACTIONAL_SEND: "transactional:send",
  MARKETING_SEND: "marketing:send",
  RAW_SEND: "raw:send",
  TEMPLATES_READ: "templates:read",
  WILDCARD: "*",
} as const;

export type Scope = typeof SCOPES[keyof typeof SCOPES];

const ALL_SCOPES: readonly Scope[] = Object.values(SCOPES).filter((s) => s !== SCOPES.WILDCARD);

export function parseScopes(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s) => typeof s === "string");
  } catch {
    return [];
  }
}

export function hasScope(keyScopes: string[], required: Scope): boolean {
  if (keyScopes.includes(SCOPES.WILDCARD)) return true;
  return keyScopes.includes(required);
}

export function validateScopes(scopes: unknown): { ok: true; scopes: string[] } | { ok: false; error: string } {
  if (!Array.isArray(scopes)) return { ok: false, error: "scopes must be an array" };
  if (scopes.length === 0) return { ok: false, error: "scopes cannot be empty" };

  const valid = [...ALL_SCOPES, SCOPES.WILDCARD] as string[];
  for (const s of scopes) {
    if (typeof s !== "string") return { ok: false, error: "scope must be a string" };
    if (!valid.includes(s)) return { ok: false, error: `unknown scope: ${s} (valid: ${valid.join(", ")})` };
  }
  return { ok: true, scopes: scopes as string[] };
}
