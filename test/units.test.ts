import { describe, expect, it } from "vitest";
import { SCOPES, hasScope, parseScopes, validateScopes } from "../src/scopes";
import { corsHeaders, isOriginForbidden, parseOrigins } from "../src/cors";
import { generateApiKey, sha256Hex, timingSafeEqual } from "../src/utils/crypto";
import { extractBearer } from "../src/auth";

describe("scopes", () => {
  it("grants a scope the key explicitly holds", () => {
    expect(hasScope(["transactional:send"], SCOPES.TRANSACTIONAL_SEND)).toBe(true);
  });

  it("denies a scope the key does not hold", () => {
    expect(hasScope(["transactional:send"], SCOPES.MARKETING_SEND)).toBe(false);
  });

  it("treats the wildcard as every scope", () => {
    expect(hasScope(["*"], SCOPES.RAW_SEND)).toBe(true);
  });

  it("denies everything for an empty scope list", () => {
    expect(hasScope([], SCOPES.RAW_SEND)).toBe(false);
  });

  it("parses a json scope array and drops non-strings", () => {
    expect(parseScopes('["a", 1, "b"]')).toEqual(["a", "b"]);
  });

  it("fails closed on malformed or non-array scope json", () => {
    expect(parseScopes("{not json")).toEqual([]);
    expect(parseScopes('{"a":1}')).toEqual([]);
  });

  it("rejects unknown scopes at creation time", () => {
    const result = validateScopes(["transactional:send", "admin:everything"]);
    expect(result.ok).toBe(false);
  });

  it("rejects an empty or non-array scope list", () => {
    expect(validateScopes([]).ok).toBe(false);
    expect(validateScopes("*").ok).toBe(false);
  });

  it("accepts the full set of known scopes", () => {
    expect(validateScopes(Object.values(SCOPES)).ok).toBe(true);
  });
});

describe("cors", () => {
  const allowed = parseOrigins("https://a.com, https://b.com ,");

  it("trims and drops empty entries in the allowlist", () => {
    expect(allowed).toEqual(["https://a.com", "https://b.com"]);
  });

  it("reflects an allowlisted origin", () => {
    expect(corsHeaders("https://a.com", allowed)["Access-Control-Allow-Origin"]).toBe("https://a.com");
  });

  it("omits the allow-origin header for an unknown origin", () => {
    expect(corsHeaders("https://evil.com", allowed)["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("blocks a browser request from an unlisted origin", () => {
    expect(isOriginForbidden("https://evil.com", allowed)).toBe(true);
  });

  it("allows a server-to-server request that sends no Origin", () => {
    expect(isOriginForbidden(null, allowed)).toBe(false);
  });

  it("always sets Vary: Origin so caches do not leak across origins", () => {
    expect(corsHeaders(null, allowed).Vary).toBe("Origin");
  });
});

describe("crypto", () => {
  it("mints prefixed keys with a matching prefix slice", () => {
    const { raw, prefix } = generateApiKey();
    expect(raw.startsWith("mb_")).toBe(true);
    expect(prefix).toBe(raw.slice(0, 12));
  });

  it("mints a distinct key each time", () => {
    expect(generateApiKey().raw).not.toBe(generateApiKey().raw);
  });

  it("hashes deterministically to 64 hex chars", async () => {
    const a = await sha256Hex("hello");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await sha256Hex("hello")).toBe(a);
    expect(await sha256Hex("hellp")).not.toBe(a);
  });

  it("compares equal strings as equal and different ones as different", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });
});

describe("bearer extraction", () => {
  it("pulls the token out of a well-formed header", () => {
    expect(extractBearer("Bearer mb_abc")).toBe("mb_abc");
  });

  it("is case-insensitive on the scheme and trims the token", () => {
    expect(extractBearer("bearer   mb_abc  ")).toBe("mb_abc");
  });

  it("returns null for a missing or malformed header", () => {
    expect(extractBearer(null)).toBeNull();
    expect(extractBearer("Basic abc")).toBeNull();
    expect(extractBearer("Bearer")).toBeNull();
  });
});
