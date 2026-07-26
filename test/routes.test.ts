import { SELF, createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KeyStore, type ApiKeyView } from "../src/keystore";
import { authenticateCaller } from "../src/auth";
import { SCOPES } from "../src/scopes";
import { handleRawSend } from "../src/routes/raw";
import { handleTransactionalSend } from "../src/routes/transactional";
import { handleMarketingSend } from "../src/routes/marketing";

const ADMIN = "test-admin-token";
const ALLOWED_ORIGIN = "http://localhost:3000";

function store() {
  return new KeyStore(env.DB);
}

async function makeKey(scopes: string[], monthlyQuota: number | null = null) {
  return store().create({ name: "test", scopes, monthlyQuota });
}

async function sentCount(id: string) {
  const row = await env.DB.prepare(`SELECT sent_count FROM api_keys WHERE id = ?`)
    .bind(id)
    .first<{ sent_count: number }>();
  return row?.sent_count ?? 0;
}

function jsonRequest(body: unknown, token: string) {
  return new Request("https://mailbuddy.test/x", {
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

type SendHandler = (
  request: Request,
  env: typeof import("cloudflare:test").env,
  headers: Record<string, string>,
  key: ApiKeyView,
  ctx: ExecutionContext
) => Promise<Response>;

/** Calls a send handler and drains its ctx.waitUntil work so the send log is observable. */
async function send(handler: SendHandler, request: Request, key: ApiKeyView): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await handler(request, env, {}, key, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("routing and method handling", () => {
  it("serves health without a key", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; providers: string[] };
    expect(body.ok).toBe(true);
    expect(body.providers).toContain("resend");
  });

  it("404s an unknown path", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/nope");
    expect(res.status).toBe(404);
  });

  it("405s a wrong method on a known path", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/health", { method: "POST" });
    expect(res.status).toBe(405);
  });

  it("answers a preflight with 204", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/raw/send", {
      method: "OPTIONS",
      headers: { Origin: ALLOWED_ORIGIN },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ALLOWED_ORIGIN);
  });

  it("blocks a browser request from an origin outside the allowlist", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/health", {
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });
});

describe("authentication and scopes", () => {
  it("rejects a request with no Authorization header", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/templates");
    expect(res.status).toBe(401);
  });

  it("rejects an unknown key", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/templates", {
      headers: { Authorization: "Bearer mb_not_a_real_key" },
    });
    expect(res.status).toBe(401);
  });

  it("rejects a valid key that lacks the required scope", async () => {
    const key = await makeKey([SCOPES.TRANSACTIONAL_SEND]);
    const res = await SELF.fetch("https://mailbuddy.test/v1/marketing/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${key.rawKey}`, "Content-Type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(403);
  });

  it("accepts a key holding the wildcard scope", async () => {
    const key = await makeKey(["*"]);
    const res = await SELF.fetch("https://mailbuddy.test/v1/templates", {
      headers: { Authorization: `Bearer ${key.rawKey}` },
    });
    expect(res.status).toBe(200);
  });

  it("rejects a revoked key", async () => {
    const key = await makeKey(["*"]);
    await store().revoke(key.id);

    const res = await SELF.fetch("https://mailbuddy.test/v1/templates", {
      headers: { Authorization: `Bearer ${key.rawKey}` },
    });
    expect(res.status).toBe(401);
  });

  it("rejects an admin route without the admin token", async () => {
    const key = await makeKey(["*"]);
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/keys", {
      headers: { Authorization: `Bearer ${key.rawKey}` },
    });
    expect(res.status).toBe(401);
  });

  it("accepts the admin token on admin routes", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/keys", {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(200);
  });

  it("records last_used_at through ctx.waitUntil rather than losing it", async () => {
    const key = await makeKey(["*"]);
    expect((await store().getById(key.id))?.lastUsedAt).toBeNull();

    const ctx = createExecutionContext();
    const request = new Request("https://mailbuddy.test/v1/templates", {
      headers: { Authorization: `Bearer ${key.rawKey}` },
    });
    const auth = await authenticateCaller(request, env, SCOPES.TEMPLATES_READ, ctx);
    expect(auth.ok).toBe(true);

    await waitOnExecutionContext(ctx);
    expect((await store().getById(key.id))?.lastUsedAt).not.toBeNull();
  });
});

describe("admin key management", () => {
  it("returns the raw key exactly once, at creation", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/keys", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "ci", scopes: ["raw:send"] }),
    });
    expect(res.status).toBe(201);

    const created = (await res.json()) as { key: { id: string; rawKey: string } };
    expect(created.key.rawKey).toMatch(/^mb_/);

    const fetched = await SELF.fetch(`https://mailbuddy.test/v1/admin/keys/${created.key.id}`, {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(JSON.stringify(await fetched.json())).not.toContain(created.key.rawKey);
  });

  it("rejects an unknown scope at creation", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/keys", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "bad", scopes: ["admin:everything"] }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects malformed json with 400", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/keys", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "application/json" },
      body: "{not json",
    });
    expect(res.status).toBe(400);
  });

  it("404s a revoke against an unknown id", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/keys/nope/revoke", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(404);
  });

  it("writes an audit entry for key creation", async () => {
    await SELF.fetch("https://mailbuddy.test/v1/admin/keys", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "audited", scopes: ["raw:send"] }),
    });

    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/audit", {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    const body = (await res.json()) as { entries: Array<{ action: string }> };
    expect(body.entries.some((e) => e.action === "key.create")).toBe(true);
  });
});

describe("raw send", () => {
  it("sends and reports the provider that succeeded", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const key = await makeKey([SCOPES.RAW_SEND], 10);

    const res = await send(handleRawSend, jsonRequest({ to: "a@b.com", subject: "hi", html: "<p>hi</p>" }, key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; provider: string };
    expect(body.ok).toBe(true);
    expect(body.provider).toBe("resend");
    expect(await sentCount(key.id)).toBe(1);
  });

  it("falls over to the next provider when the first one errors", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("resend down", { status: 500 }))
      .mockResolvedValueOnce(okProviderResponse());
    const key = await makeKey([SCOPES.RAW_SEND], 10);

    const res = await send(handleRawSend, jsonRequest({ to: "a@b.com", subject: "hi", html: "<p>hi</p>" }, key.rawKey), (await store().getById(key.id))!);

    const body = (await res.json()) as { ok: boolean; provider: string };
    expect(res.status).toBe(200);
    expect(body.provider).toBe("brevo");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("returns 502 and refunds the quota when every provider fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("down", { status: 500 }));
    const key = await makeKey([SCOPES.RAW_SEND], 10);

    const res = await send(handleRawSend, jsonRequest({ to: "a@b.com", subject: "hi", html: "<p>hi</p>" }, key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(502);
    expect(await sentCount(key.id), "a failed send must not consume quota").toBe(0);
  });

  it("rejects a body that fails schema validation with 400", async () => {
    const key = await makeKey([SCOPES.RAW_SEND], 10);

    const res = await send(handleRawSend, jsonRequest({ to: "not-an-email", subject: "hi", html: "<p>hi</p>" }, key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(400);
    expect(await sentCount(key.id)).toBe(0);
  });

  it("blocks the send once the quota is exhausted", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const key = await makeKey([SCOPES.RAW_SEND], 1);
    const view = (await store().getById(key.id))!;
    const body = { to: "a@b.com", subject: "hi", html: "<p>hi</p>" };

    expect((await send(handleRawSend, jsonRequest(body, key.rawKey), view)).status).toBe(200);

    const blocked = await send(handleRawSend, jsonRequest(body, key.rawKey), view);
    expect(blocked.status).toBe(429);
  });
});

describe("transactional send", () => {
  it("renders a template and sends it", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const key = await makeKey([SCOPES.TRANSACTIONAL_SEND], 10);

    const res = await send(
      handleTransactionalSend,
      jsonRequest(
        {
          template: "verify-email",
          to: "a@b.com",
          context: { verificationUrl: "https://example.com/v" },
        },
        key.rawKey
      ),
      (await store().getById(key.id))!
    );

    expect(res.status).toBe(200);
  });

  it("returns 400, not 502, when the template context is invalid", async () => {
    const key = await makeKey([SCOPES.TRANSACTIONAL_SEND], 10);

    const res = await send(handleTransactionalSend, jsonRequest({ template: "verify-email", to: "a@b.com", context: {} }, key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(400);
    expect(await sentCount(key.id), "a rejected render must not consume quota").toBe(0);
  });

  it("404s an unknown template", async () => {
    const key = await makeKey([SCOPES.TRANSACTIONAL_SEND], 10);

    const res = await send(handleTransactionalSend, jsonRequest({ template: "nope", to: "a@b.com", context: {} }, key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(404);
  });

  it("refuses to send a marketing template on the transactional route", async () => {
    const key = await makeKey([SCOPES.TRANSACTIONAL_SEND], 10);

    const res = await send(handleTransactionalSend, jsonRequest({ template: "newsletter", to: "a@b.com", context: {} }, key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(400);
  });
});

describe("marketing send", () => {
  const body = (recipients: string[]) => ({
    template: "announcement",
    recipients,
    context: { headline: "News" },
  });

  it("reserves the whole batch and sends to every recipient", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const key = await makeKey([SCOPES.MARKETING_SEND], 10);

    const res = await send(handleMarketingSend, jsonRequest(body(["a@b.com", "c@d.com", "e@f.com"]), key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(200);
    const parsed = (await res.json()) as { sent: number; failed: number };
    expect(parsed.sent).toBe(3);
    expect(parsed.failed).toBe(0);
    expect(await sentCount(key.id)).toBe(3);
  });

  it("rejects the whole batch when it does not fit the quota, consuming nothing", async () => {
    const key = await makeKey([SCOPES.MARKETING_SEND], 2);

    const res = await send(handleMarketingSend, jsonRequest(body(["a@b.com", "c@d.com", "e@f.com"]), key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(429);
    expect(await sentCount(key.id), "a rejected batch must not burn quota").toBe(0);
  });

  it("refunds every unit when all sends fail", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("down", { status: 500 }));
    const key = await makeKey([SCOPES.MARKETING_SEND], 10);

    const res = await send(handleMarketingSend, jsonRequest(body(["a@b.com", "c@d.com"]), key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(502);
    expect(await sentCount(key.id)).toBe(0);
  });

  it("keeps quota only for the recipients that actually went out", async () => {
    let call = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      call++;
      return call === 1 ? okProviderResponse() : new Response("down", { status: 500 });
    });
    const key = await makeKey([SCOPES.MARKETING_SEND], 10);

    const res = await send(handleMarketingSend, jsonRequest(body(["a@b.com", "c@d.com"]), key.rawKey), (await store().getById(key.id))!);

    const parsed = (await res.json()) as { sent: number; failed: number };
    expect(parsed.sent).toBe(1);
    expect(parsed.failed).toBe(1);
    expect(await sentCount(key.id), "only the delivered recipient stays charged").toBe(1);
  });

  it("refuses a transactional template on the marketing route", async () => {
    const key = await makeKey([SCOPES.MARKETING_SEND], 10);

    const res = await send(handleMarketingSend, jsonRequest(
        { template: "verify-email", recipients: ["a@b.com"], context: {} },
        key.rawKey
      ), (await store().getById(key.id))!);

    expect(res.status).toBe(400);
  });

  it("caps the recipient list at the schema limit", async () => {
    const key = await makeKey([SCOPES.MARKETING_SEND], 1000);
    const many = Array.from({ length: 101 }, (_, i) => `u${i}@example.com`);

    const res = await send(handleMarketingSend, jsonRequest(body(many), key.rawKey), (await store().getById(key.id))!);

    expect(res.status).toBe(400);
  });
});
