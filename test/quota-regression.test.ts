import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { KeyStore } from "../src/keystore";

/** The pre-fix implementation, inlined, to prove the concurrency test can actually detect it. */
async function legacyConsumeQuota(db: D1Database, id: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT monthly_quota, sent_count, quota_reset_at FROM api_keys WHERE id = ?`)
    .bind(id)
    .first<{ monthly_quota: number | null; sent_count: number }>();
  if (!row) return false;
  if (row.monthly_quota == null) return true;
  if ((row.sent_count ?? 0) >= row.monthly_quota) return false;
  await db.prepare(`UPDATE api_keys SET sent_count = sent_count + 1 WHERE id = ?`).bind(id).run();
  return true;
}

describe("regression guard", () => {
  it("legacy read-then-write overshoots the quota under the same concurrency", async () => {
    const store = new KeyStore(env.DB);
    const key = await store.create({ name: "legacy", scopes: ["*"], monthlyQuota: 10 });

    const results = await Promise.all(
      Array.from({ length: 25 }, () => legacyConsumeQuota(env.DB, key.id))
    );

    const allowed = results.filter(Boolean).length;
    console.log(`legacy allowed ${allowed} sends against a quota of 10`);
    expect(allowed).toBeGreaterThan(10);
  });
});
