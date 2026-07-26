import { SELF, createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KeyStore, type ApiKeyView } from "../src/keystore";
import { handleMarketingSend } from "../src/routes/marketing";
import { SCOPES } from "../src/scopes";
import { DEFAULT_LIST, LIST_UNSUBSCRIBE_POST_VALUE, ROUTES } from "../src/constants";
import {
  UnsubscribeStore,
  signUnsubscribeToken,
  unsubscribeUrl,
  verifyUnsubscribeToken,
} from "../src/unsubscribe";

const ADMIN = "test-admin-token";
const SECRET = "test-unsubscribe-secret";

function store() {
  return new KeyStore(env.DB);
}

function suppression() {
  return new UnsubscribeStore(env.DB);
}

function uniqueEmail(label: string) {
  return `${label}-${crypto.randomUUID()}@example.com`;
}

async function marketingKey(quota: number | null = 100) {
  return store().create({ name: "unsub", scopes: [SCOPES.MARKETING_SEND], monthlyQuota: quota });
}

function jsonRequest(body: unknown, token: string) {
  return new Request("https://mailbuddy.test/v1/marketing/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function okProviderResponse() {
  return new Response(JSON.stringify({ id: "msg-1", messageId: "msg-1" }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

async function sendMarketing(body: unknown, key: ApiKeyView, rawKey: string) {
  const ctx = createExecutionContext();
  const res = await handleMarketingSend(jsonRequest(body, rawKey), env, {}, key, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("unsubscribe tokens", () => {
  it("round-trips an email and list", async () => {
    const token = await signUnsubscribeToken(SECRET, { email: "a@b.com", list: "marketing" });
    expect(await verifyUnsubscribeToken(SECRET, token)).toEqual({
      email: "a@b.com",
      list: "marketing",
    });
  });

  it("survives addresses containing separators and plus tags", async () => {
    const email = "first.last+tag@sub.example.co.uk";
    const token = await signUnsubscribeToken(SECRET, { email, list: "product-news" });
    expect(await verifyUnsubscribeToken(SECRET, token)).toEqual({ email, list: "product-news" });
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await signUnsubscribeToken("other-secret", { email: "a@b.com", list: "marketing" });
    expect(await verifyUnsubscribeToken(SECRET, token)).toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const token = await signUnsubscribeToken(SECRET, { email: "a@b.com", list: "marketing" });
    const [, signature] = token.split(".");
    const forged = `${btoa("evil@b.com\nmarketing").replace(/=+$/, "")}.${signature}`;
    expect(await verifyUnsubscribeToken(SECRET, forged)).toBeNull();
  });

  it("rejects a tampered signature", async () => {
    const token = await signUnsubscribeToken(SECRET, { email: "a@b.com", list: "marketing" });
    const [payload] = token.split(".");
    expect(await verifyUnsubscribeToken(SECRET, `${payload}.${"0".repeat(64)}`)).toBeNull();
  });

  it("rejects structurally invalid tokens", async () => {
    for (const bad of ["", "nodot", ".", "..", "!!!.!!!"]) {
      expect(await verifyUnsubscribeToken(SECRET, bad)).toBeNull();
    }
  });

  it("builds a link without doubling the slash", () => {
    const url = unsubscribeUrl("https://api.example.com/", ROUTES.UNSUBSCRIBE, "abc");
    expect(url).toBe("https://api.example.com/v1/unsubscribe?token=abc");
  });
});

describe("UnsubscribeStore", () => {
  it("records and detects an opt-out", async () => {
    const email = uniqueEmail("opt");
    expect(await suppression().has(email)).toBe(false);

    await suppression().add({ email, source: "admin" });
    expect(await suppression().has(email)).toBe(true);
  });

  it("matches case-insensitively", async () => {
    const email = uniqueEmail("Case");
    await suppression().add({ email: email.toUpperCase(), source: "admin" });
    expect(await suppression().has(email.toLowerCase())).toBe(true);
  });

  it("keeps lists independent", async () => {
    const email = uniqueEmail("lists");
    await suppression().add({ email, list: "newsletter", source: "admin" });

    expect(await suppression().has(email, "newsletter")).toBe(true);
    expect(await suppression().has(email, DEFAULT_LIST)).toBe(false);
  });

  it("is idempotent on repeat opt-out", async () => {
    const email = uniqueEmail("repeat");
    await suppression().add({ email, source: "admin" });
    await expect(suppression().add({ email, source: "one-click" })).resolves.toBeUndefined();
    expect(await suppression().has(email)).toBe(true);
  });

  it("removes an opt-out and reports whether anything changed", async () => {
    const email = uniqueEmail("remove");
    await suppression().add({ email, source: "admin" });

    expect(await suppression().remove(email)).toBe(true);
    expect(await suppression().has(email)).toBe(false);
    expect(await suppression().remove(email)).toBe(false);
  });

  it("partitions a recipient list in one pass", async () => {
    const optedOut = uniqueEmail("out");
    const active = uniqueEmail("in");
    await suppression().add({ email: optedOut, source: "admin" });

    const result = await suppression().partition([active, optedOut]);
    expect(result.deliverable).toEqual([active]);
    expect(result.suppressed).toEqual([optedOut]);
  });

  it("handles an empty partition without querying", async () => {
    expect(await suppression().partition([])).toEqual({ deliverable: [], suppressed: [] });
  });
});

describe("public unsubscribe endpoint", () => {
  it("honours a one-click POST and returns json", async () => {
    const email = uniqueEmail("oneclick");
    const token = await signUnsubscribeToken(SECRET, { email, list: DEFAULT_LIST });

    const res = await SELF.fetch(
      `https://mailbuddy.test${ROUTES.UNSUBSCRIBE}?token=${encodeURIComponent(token)}`,
      { method: "POST" }
    );

    expect(res.status).toBe(200);
    expect((await res.json() as { unsubscribed: boolean }).unsubscribed).toBe(true);
    expect(await suppression().has(email)).toBe(true);
  });

  it("honours a GET link click and returns a html page", async () => {
    const email = uniqueEmail("link");
    const token = await signUnsubscribeToken(SECRET, { email, list: DEFAULT_LIST });

    const res = await SELF.fetch(
      `https://mailbuddy.test${ROUTES.UNSUBSCRIBE}?token=${encodeURIComponent(token)}`
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(await res.text()).toContain("unsubscribed");
    expect(await suppression().has(email)).toBe(true);
  });

  it("needs no credentials", async () => {
    const email = uniqueEmail("anon");
    const token = await signUnsubscribeToken(SECRET, { email, list: DEFAULT_LIST });

    const res = await SELF.fetch(
      `https://mailbuddy.test${ROUTES.UNSUBSCRIBE}?token=${encodeURIComponent(token)}`,
      { method: "POST" }
    );
    expect(res.status).not.toBe(401);
  });

  it("rejects a forged token without recording anything", async () => {
    const res = await SELF.fetch(`https://mailbuddy.test${ROUTES.UNSUBSCRIBE}?token=forged.deadbeef`, {
      method: "POST",
    });
    expect(res.status).toBe(400);
  });

  it("rejects a missing token", async () => {
    const res = await SELF.fetch(`https://mailbuddy.test${ROUTES.UNSUBSCRIBE}`, { method: "POST" });
    expect(res.status).toBe(400);
  });

  it("405s a method it does not support", async () => {
    const res = await SELF.fetch(`https://mailbuddy.test${ROUTES.UNSUBSCRIBE}`, { method: "PATCH" });
    expect(res.status).toBe(405);
  });

  it("escapes the address it echoes back", async () => {
    const email = `x<script>alert(1)</script>@example.com`;
    const token = await signUnsubscribeToken(SECRET, { email, list: DEFAULT_LIST });

    const res = await SELF.fetch(
      `https://mailbuddy.test${ROUTES.UNSUBSCRIBE}?token=${encodeURIComponent(token)}`
    );
    const html = await res.text();

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("marketing send honours the suppression list", () => {
  const body = (recipients: unknown[], extra: Record<string, unknown> = {}) => ({
    template: "announcement",
    recipients,
    context: { headline: "News" },
    ...extra,
  });

  it("attaches RFC 8058 headers to every message", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const key = await marketingKey();

    await sendMarketing(body([uniqueEmail("hdr")]), (await store().getById(key.id))!, key.rawKey);

    const payload = JSON.parse(String(fetchSpy.mock.calls[0]![1]!.body));
    expect(payload.headers["List-Unsubscribe"]).toMatch(/^<https:\/\/.+\/v1\/unsubscribe\?token=.+>$/);
    expect(payload.headers["List-Unsubscribe-Post"]).toBe(LIST_UNSUBSCRIBE_POST_VALUE);
  });

  it("mints a distinct opt-out token per recipient", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const key = await marketingKey();

    await sendMarketing(
      body([uniqueEmail("a"), uniqueEmail("b")]),
      (await store().getById(key.id))!,
      key.rawKey
    );

    const first = JSON.parse(String(fetchSpy.mock.calls[0]![1]!.body)).headers["List-Unsubscribe"];
    const second = JSON.parse(String(fetchSpy.mock.calls[1]![1]!.body)).headers["List-Unsubscribe"];
    expect(first).not.toBe(second);
  });

  it("skips recipients who have opted out and does not charge quota for them", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const optedOut = uniqueEmail("skip");
    const active = uniqueEmail("keep");
    await suppression().add({ email: optedOut, source: "admin" });

    const key = await marketingKey(10);
    const res = await sendMarketing(
      body([active, optedOut]),
      (await store().getById(key.id))!,
      key.rawKey
    );

    const parsed = (await res.json()) as { sent: number; suppressed: number; suppressedRecipients: string[] };
    expect(parsed.sent).toBe(1);
    expect(parsed.suppressed).toBe(1);
    expect(parsed.suppressedRecipients).toEqual([optedOut]);

    const row = await env.DB.prepare(`SELECT sent_count FROM api_keys WHERE id = ?`)
      .bind(key.id)
      .first<{ sent_count: number }>();
    expect(row?.sent_count, "only the delivered recipient is charged").toBe(1);
  });

  it("sends nothing when the whole list has opted out", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const optedOut = uniqueEmail("all");
    await suppression().add({ email: optedOut, source: "admin" });

    const key = await marketingKey(10);
    const res = await sendMarketing(body([optedOut]), (await store().getById(key.id))!, key.rawKey);

    expect(res.status).toBe(200);
    expect((await res.json() as { sent: number }).sent).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("respects per-list opt-out rather than suppressing globally", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const email = uniqueEmail("perlist");
    await suppression().add({ email, list: "newsletter", source: "admin" });

    const key = await marketingKey(10);
    const res = await sendMarketing(
      body([email], { list: "product-news" }),
      (await store().getById(key.id))!,
      key.rawKey
    );

    expect((await res.json() as { sent: number }).sent).toBe(1);
  });

  it("merges per-recipient context over the shared context", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const key = await marketingKey();

    await sendMarketing(
      body([
        { email: uniqueEmail("ctx"), context: { userName: "Ada" } },
        { email: uniqueEmail("ctx") },
      ]),
      (await store().getById(key.id))!,
      key.rawKey
    );

    const first = JSON.parse(String(fetchSpy.mock.calls[0]![1]!.body));
    const second = JSON.parse(String(fetchSpy.mock.calls[1]![1]!.body));
    expect(first.html).toContain("Hi Ada,");
    expect(second.html).toContain("Hi there,");
  });

  it("refuses to send when the unsubscribe secret is not configured", async () => {
    const key = await marketingKey();
    const envWithoutSecret = { ...env, UNSUBSCRIBE_SECRET: undefined };

    const ctx = createExecutionContext();
    const res = await handleMarketingSend(
      jsonRequest(body([uniqueEmail("nosecret")]), key.rawKey),
      envWithoutSecret,
      {},
      (await store().getById(key.id))!,
      ctx
    );
    await waitOnExecutionContext(ctx);

    expect(res.status).toBe(500);
  });
});

describe("admin suppression management", () => {
  it("requires the admin token", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/unsubscribes");
    expect(res.status).toBe(401);
  });

  it("adds and lists an opt-out", async () => {
    const email = uniqueEmail("adminadd");

    const added = await SELF.fetch("https://mailbuddy.test/v1/admin/unsubscribes", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    expect(added.status).toBe(200);

    const listed = await SELF.fetch("https://mailbuddy.test/v1/admin/unsubscribes", {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    const listBody = (await listed.json()) as { unsubscribes: Array<{ email: string }> };
    expect(listBody.unsubscribes.some((u) => u.email === email)).toBe(true);
  });

  it("rejects a malformed email", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/unsubscribes", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "not-an-email" }),
    });
    expect(res.status).toBe(400);
  });

  it("resubscribes an address and 404s the second attempt", async () => {
    const email = uniqueEmail("resub");
    await suppression().add({ email, source: "admin" });

    const removed = await SELF.fetch(
      `https://mailbuddy.test/v1/admin/unsubscribes?email=${encodeURIComponent(email)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${ADMIN}` } }
    );
    expect(removed.status).toBe(200);
    expect(await suppression().has(email)).toBe(false);

    const again = await SELF.fetch(
      `https://mailbuddy.test/v1/admin/unsubscribes?email=${encodeURIComponent(email)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${ADMIN}` } }
    );
    expect(again.status).toBe(404);
  });

  it("405s an unsupported method", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/unsubscribes", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(405);
  });
});
