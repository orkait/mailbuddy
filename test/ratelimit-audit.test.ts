import { createExecutionContext, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { RateLimiter, clientIp } from "../src/ratelimit";
import { AuditLog } from "../src/audit";
import { authenticateAdmin } from "../src/auth";
import { uuid } from "../src/utils/crypto";

// Storage is shared across tests in this pool version, so every test claims its own ip.
let ipCounter = 0;
function freshIp(): string {
  ipCounter++;
  return `203.0.113.${ipCounter}`;
}

function adminRequest(token: string, ip: string) {
  return new Request("https://mailbuddy.test/v1/admin/keys", {
    headers: { Authorization: `Bearer ${token}`, "CF-Connecting-IP": ip },
  });
}

describe("client ip extraction", () => {
  it("prefers the Cloudflare header", () => {
    const request = new Request("https://x.test", {
      headers: { "CF-Connecting-IP": "1.1.1.1", "X-Forwarded-For": "2.2.2.2" },
    });
    expect(clientIp(request)).toBe("1.1.1.1");
  });

  it("falls back to the first X-Forwarded-For entry", () => {
    const request = new Request("https://x.test", {
      headers: { "X-Forwarded-For": "2.2.2.2, 3.3.3.3" },
    });
    expect(clientIp(request)).toBe("2.2.2.2");
  });

  it("reports unknown when neither header is present", () => {
    expect(clientIp(new Request("https://x.test"))).toBe("unknown");
  });
});

describe("RateLimiter", () => {
  it("does not block below the failure threshold", async () => {
    const limiter = new RateLimiter(env.DB);
    const ip = freshIp();
    for (let i = 0; i < 9; i++) await limiter.recordFailure(ip, "admin");

    const result = await limiter.check(ip, "admin");
    expect(result.blocked).toBe(false);
    expect(result.fails).toBe(9);
  });

  it("blocks once the threshold is reached", async () => {
    const limiter = new RateLimiter(env.DB);
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await limiter.recordFailure(ip, "admin");

    expect((await limiter.check(ip, "admin")).blocked).toBe(true);
  });

  it("counts each kind separately", async () => {
    const limiter = new RateLimiter(env.DB);
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await limiter.recordFailure(ip, "admin");

    expect((await limiter.check(ip, "caller")).blocked).toBe(false);
  });

  it("scopes failures to the offending ip", async () => {
    const limiter = new RateLimiter(env.DB);
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await limiter.recordFailure(ip, "admin");

    expect((await limiter.check(freshIp(), "admin")).blocked).toBe(false);
  });

  it("ignores failures that fall outside the window", async () => {
    const limiter = new RateLimiter(env.DB);
    const ip = freshIp();
    const stale = Date.now() - 120_000;
    for (let i = 0; i < 10; i++) {
      await env.DB.prepare(`INSERT INTO auth_failures (ip, ts, kind) VALUES (?, ?, ?)`)
        .bind(ip, stale, "admin")
        .run();
    }

    expect((await limiter.check(ip, "admin")).blocked).toBe(false);
  });

  it("clears the counter on a successful auth", async () => {
    const limiter = new RateLimiter(env.DB);
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await limiter.recordFailure(ip, "admin");
    await limiter.clearSuccess(ip, "admin");

    expect((await limiter.check(ip, "admin")).blocked).toBe(false);
  });
});

describe("admin brute-force protection", () => {
  it("returns 429 after repeated bad tokens from the same ip", async () => {
    const ctx = createExecutionContext();
    const ip = freshIp();

    for (let i = 0; i < 10; i++) {
      const result = await authenticateAdmin(adminRequest("wrong", ip), env, ctx);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.status).toBe(401);
    }

    const blocked = await authenticateAdmin(adminRequest("wrong", ip), env, ctx);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.status).toBe(429);
  });

  it("still admits the correct token while that ip is rate limited", async () => {
    const ctx = createExecutionContext();
    const ip = freshIp();
    for (let i = 0; i < 12; i++) await authenticateAdmin(adminRequest("wrong", ip), env, ctx);

    const result = await authenticateAdmin(adminRequest("test-admin-token", ip), env, ctx);
    expect(result.ok).toBe(true);
  });
});

describe("AuditLog", () => {
  it("stores and returns structured meta", async () => {
    const audit = new AuditLog(env.DB);
    const target = uuid();
    await audit.log({ action: "key.create", targetId: target, meta: { name: "ci" } });

    const entries = await audit.list();
    const entry = entries.find((e) => e.target_id === target);
    expect(entry?.meta).toEqual({ name: "ci" });
  });

  it("returns newest entries first", async () => {
    const audit = new AuditLog(env.DB);
    const older = `older-${uuid()}`;
    const newer = `newer-${uuid()}`;
    await audit.log({ action: older });
    await audit.log({ action: newer });

    const entries = await audit.list();
    const newerIndex = entries.findIndex((e) => e.action === newer);
    const olderIndex = entries.findIndex((e) => e.action === older);
    expect(newerIndex).toBeGreaterThanOrEqual(0);
    expect(newerIndex).toBeLessThan(olderIndex);
  });

  it("does not let one malformed meta row break the whole listing", async () => {
    const audit = new AuditLog(env.DB);
    const goodAction = `good-${uuid()}`;
    const corruptAction = `corrupt-${uuid()}`;
    await audit.log({ action: goodAction, meta: { fine: true } });
    await env.DB.prepare(
      `INSERT INTO admin_audit (id, ts, action, target_id, ip, user_agent, meta) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(uuid(), Date.now(), corruptAction, null, null, null, "{not json")
      .run();

    const entries = await audit.list();
    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(entries.find((e) => e.action === corruptAction)?.meta).toEqual({ unparsed: "{not json" });
    expect(entries.find((e) => e.action === goodAction)?.meta).toEqual({ fine: true });
  });

  it("never throws out of log(), even on a bad insert", async () => {
    const audit = new AuditLog({
      prepare: () => {
        throw new Error("db gone");
      },
    } as unknown as D1Database);

    await expect(audit.log({ action: "x" })).resolves.toBeUndefined();
  });
});
