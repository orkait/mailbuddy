import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { KeyStore, isActive } from "../src/keystore";

function store() {
  return new KeyStore(env.DB);
}

async function keyWithQuota(quota: number | null) {
  return store().create({ name: "test", scopes: ["*"], monthlyQuota: quota });
}

describe("KeyStore quota", () => {
  it("allows sends up to the quota and blocks the one that would exceed it", async () => {
    const key = await keyWithQuota(3);

    for (let i = 0; i < 3; i++) {
      const res = await store().consumeQuota(key.id);
      expect(res.ok, `send ${i + 1} should be allowed`).toBe(true);
    }

    const blocked = await store().consumeQuota(key.id);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.reason).toBe("Monthly quota exceeded");
  });

  it("does not overshoot the quota under concurrent reservations", async () => {
    const key = await keyWithQuota(10);

    const results = await Promise.all(
      Array.from({ length: 25 }, () => store().consumeQuota(key.id))
    );

    const allowed = results.filter((r) => r.ok).length;
    expect(allowed).toBe(10);

    const row = await env.DB.prepare(`SELECT sent_count FROM api_keys WHERE id = ?`)
      .bind(key.id)
      .first<{ sent_count: number }>();
    expect(row?.sent_count).toBe(10);
  });

  it("treats a null quota as unlimited but still counts sends", async () => {
    const key = await keyWithQuota(null);

    const res = await store().consumeQuota(key.id, 500);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.remaining).toBeNull();

    const row = await env.DB.prepare(`SELECT sent_count FROM api_keys WHERE id = ?`)
      .bind(key.id)
      .first<{ sent_count: number }>();
    expect(row?.sent_count).toBe(500);
  });

  it("reserves a bulk batch atomically or not at all", async () => {
    const key = await keyWithQuota(10);

    const tooBig = await store().consumeQuota(key.id, 11);
    expect(tooBig.ok).toBe(false);

    const row = await env.DB.prepare(`SELECT sent_count FROM api_keys WHERE id = ?`)
      .bind(key.id)
      .first<{ sent_count: number }>();
    expect(row?.sent_count, "a rejected batch must not partially consume").toBe(0);

    const exact = await store().consumeQuota(key.id, 10);
    expect(exact.ok).toBe(true);
    if (exact.ok) expect(exact.remaining).toBe(0);
  });

  it("rolls the window and resets the counter once quota_reset_at has passed", async () => {
    const key = await keyWithQuota(5);
    await store().consumeQuota(key.id, 5);

    await env.DB.prepare(`UPDATE api_keys SET quota_reset_at = ? WHERE id = ?`)
      .bind(Date.now() - 1000, key.id)
      .run();

    const afterRoll = await store().consumeQuota(key.id, 2);
    expect(afterRoll.ok).toBe(true);

    const row = await env.DB.prepare(`SELECT sent_count, quota_reset_at FROM api_keys WHERE id = ?`)
      .bind(key.id)
      .first<{ sent_count: number; quota_reset_at: number }>();
    expect(row?.sent_count, "counter restarts at the new batch size").toBe(2);
    expect(row!.quota_reset_at).toBeGreaterThan(Date.now());
  });

  it("reports a missing key rather than silently allowing the send", async () => {
    const res = await store().consumeQuota("does-not-exist");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("Key not found");
  });

  it("refunds unused reservations without going negative", async () => {
    const key = await keyWithQuota(100);
    await store().consumeQuota(key.id, 50);

    await store().refundQuota(key.id, 20);
    let row = await env.DB.prepare(`SELECT sent_count FROM api_keys WHERE id = ?`)
      .bind(key.id)
      .first<{ sent_count: number }>();
    expect(row?.sent_count).toBe(30);

    await store().refundQuota(key.id, 9999);
    row = await env.DB.prepare(`SELECT sent_count FROM api_keys WHERE id = ?`)
      .bind(key.id)
      .first<{ sent_count: number }>();
    expect(row?.sent_count, "refund must floor at zero").toBe(0);
  });
});

describe("KeyStore lifecycle", () => {
  it("finds a key by its raw value and never stores the raw key", async () => {
    const key = await keyWithQuota(null);

    const found = await store().findByRawKey(key.rawKey);
    expect(found?.id).toBe(key.id);

    const row = await env.DB.prepare(`SELECT key_hash FROM api_keys WHERE id = ?`)
      .bind(key.id)
      .first<{ key_hash: string }>();
    expect(row?.key_hash).not.toBe(key.rawKey);
    expect(key.rawKey.startsWith("mb_")).toBe(true);
  });

  it("returns null for an unknown raw key", async () => {
    expect(await store().findByRawKey("mb_nope")).toBeNull();
  });

  it("revokes once and reports the second attempt as a no-op", async () => {
    const key = await keyWithQuota(null);

    expect(await store().revoke(key.id)).toBe(true);
    expect(await store().revoke(key.id)).toBe(false);

    const view = await store().getById(key.id);
    expect(isActive(view!)).toBe(false);
  });

  it("treats an expired key as inactive", async () => {
    const key = await store().create({
      name: "expired",
      scopes: ["*"],
      expiresAt: Date.now() - 1000,
    });
    const view = await store().getById(key.id);
    expect(isActive(view!)).toBe(false);
  });

  it("survives a corrupted scopes column by granting nothing", async () => {
    const key = await keyWithQuota(null);
    await env.DB.prepare(`UPDATE api_keys SET scopes = ? WHERE id = ?`)
      .bind("{not json", key.id)
      .run();

    const view = await store().getById(key.id);
    expect(view?.scopes).toEqual([]);
  });
});
