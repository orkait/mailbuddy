import { SELF, createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KeyStore, type ApiKeyView } from "../src/keystore";
import { SendLog, entryFromResult } from "../src/sendlog";
import { SCOPES } from "../src/scopes";
import { ROUTES, SEND_LOG_ERROR_MAX_LENGTH, SEND_STATUS } from "../src/constants";
import { handleMarketingSend } from "../src/routes/marketing";
import { handleRawSend } from "../src/routes/raw";

const ADMIN = "test-admin-token";

function store() {
  return new KeyStore(env.DB);
}

async function makeKey(scopes: string[], quota: number | null = null) {
  return store().create({ name: "sendlog", scopes, monthlyQuota: quota });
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
  environment: typeof env,
  headers: Record<string, string>,
  key: ApiKeyView,
  ctx: ExecutionContext
) => Promise<Response>;

async function send(handler: SendHandler, request: Request, key: ApiKeyView): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await handler(request, env, {}, key, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function rowsForKey(keyId: string) {
  const rows = await env.DB.prepare(`SELECT * FROM send_log WHERE key_id = ? ORDER BY rowid`)
    .bind(keyId)
    .all<Record<string, unknown>>();
  return rows.results ?? [];
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("entryFromResult", () => {
  it("maps a success into a sent row", () => {
    const entry = entryFromResult(
      { success: true, messageId: "abc", provider: "resend" },
      { keyId: "k", route: ROUTES.RAW_SEND, recipient: "a@b.com" }
    );
    expect(entry.status).toBe(SEND_STATUS.SENT);
    expect(entry.messageId).toBe("abc");
    expect(entry.error).toBeNull();
  });

  it("maps a failure into a failed row carrying the error", () => {
    const entry = entryFromResult(
      { success: false, error: "boom", provider: "brevo" },
      { keyId: "k", route: ROUTES.RAW_SEND, recipient: "a@b.com" }
    );
    expect(entry.status).toBe(SEND_STATUS.FAILED);
    expect(entry.error).toBe("boom");
    expect(entry.messageId).toBeNull();
  });
});

describe("SendLog", () => {
  it("writes nothing for an empty batch", async () => {
    const log = new SendLog(env.DB);
    await expect(log.record([])).resolves.toBeUndefined();
  });

  it("truncates an oversized provider error instead of storing it whole", async () => {
    const key = await makeKey(["*"]);
    const log = new SendLog(env.DB);

    await log.record([
      {
        keyId: key.id,
        route: ROUTES.RAW_SEND,
        recipient: "a@b.com",
        provider: "resend",
        status: SEND_STATUS.FAILED,
        error: "x".repeat(SEND_LOG_ERROR_MAX_LENGTH + 500),
      },
    ]);

    const [row] = await rowsForKey(key.id);
    expect((row!.error as string).length).toBe(SEND_LOG_ERROR_MAX_LENGTH + 3);
    expect(row!.error as string).toMatch(/\.\.\.$/);
  });

  it("never rejects when the insert fails", async () => {
    const log = new SendLog({
      prepare: () => {
        throw new Error("db gone");
      },
    } as unknown as D1Database);

    await expect(
      log.record([
        {
          keyId: "k",
          route: ROUTES.RAW_SEND,
          recipient: "a@b.com",
          provider: "resend",
          status: SEND_STATUS.SENT,
        },
      ])
    ).resolves.toBeUndefined();
  });

  it("filters a listing by key and by status", async () => {
    const key = await makeKey(["*"]);
    const log = new SendLog(env.DB);

    await log.record([
      { keyId: key.id, route: ROUTES.RAW_SEND, recipient: "ok@b.com", provider: "resend", status: SEND_STATUS.SENT },
      { keyId: key.id, route: ROUTES.RAW_SEND, recipient: "bad@b.com", provider: "resend", status: SEND_STATUS.FAILED },
    ]);

    expect(await log.list({ keyId: key.id })).toHaveLength(2);

    const failures = await log.list({ keyId: key.id, status: SEND_STATUS.FAILED });
    expect(failures).toHaveLength(1);
    expect((failures[0] as { recipient: string }).recipient).toBe("bad@b.com");
  });

  it("filters a listing by campaign", async () => {
    const key = await makeKey(["*"]);
    const log = new SendLog(env.DB);
    const campaign = `camp-${crypto.randomUUID()}`;

    await log.record([
      { keyId: key.id, route: ROUTES.MARKETING_SEND, recipient: "a@b.com", provider: "resend", status: SEND_STATUS.SENT, campaignId: campaign },
      { keyId: key.id, route: ROUTES.MARKETING_SEND, recipient: "c@d.com", provider: "resend", status: SEND_STATUS.SENT },
    ]);

    expect(await log.list({ campaignId: campaign })).toHaveLength(1);
  });

  it("aggregates stats per provider within the window", async () => {
    const key = await makeKey(["*"]);
    const log = new SendLog(env.DB);
    const before = Date.now();

    await log.record([
      { keyId: key.id, route: ROUTES.RAW_SEND, recipient: "a@b.com", provider: "resend", status: SEND_STATUS.SENT },
      { keyId: key.id, route: ROUTES.RAW_SEND, recipient: "b@b.com", provider: "resend", status: SEND_STATUS.SENT },
      { keyId: key.id, route: ROUTES.RAW_SEND, recipient: "c@b.com", provider: "brevo", status: SEND_STATUS.FAILED },
    ]);

    const stats = await log.stats(before);
    expect(stats.byProvider.resend).toEqual({ sent: 2, failed: 0 });
    expect(stats.byProvider.brevo).toEqual({ sent: 0, failed: 1 });
  });

  it("reports a zero failure rate for an empty window rather than dividing by zero", async () => {
    const stats = await new SendLog(env.DB).stats(Date.now() + 60_000);
    expect(stats).toMatchObject({ sent: 0, failed: 0, total: 0, failureRate: 0 });
  });

  it("excludes rows older than the window", async () => {
    const log = new SendLog(env.DB);
    const key = await makeKey(["*"]);
    const windowStart = Date.now() - 30_000;
    const baseline = await log.stats(windowStart);

    await env.DB.prepare(
      `INSERT INTO send_log (id, ts, key_id, route, recipient, provider, status) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(crypto.randomUUID(), Date.now() - 90_000, key.id, ROUTES.RAW_SEND, "old@b.com", "resend", SEND_STATUS.SENT)
      .run();

    expect(await rowsForKey(key.id), "the row is stored").toHaveLength(1);
    const after = await log.stats(windowStart);
    expect(after.total, "a row outside the window must not be counted").toBe(baseline.total);
  });
});

describe("send routes write delivery records", () => {
  it("logs one sent row per raw recipient", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okProviderResponse());
    const key = await makeKey([SCOPES.RAW_SEND], 10);

    await send(
      handleRawSend,
      jsonRequest({ to: ["a@b.com", "c@d.com"], subject: "hi", html: "<p>hi</p>" }, key.rawKey),
      (await store().getById(key.id))!
    );

    const rows = await rowsForKey(key.id);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.recipient).sort()).toEqual(["a@b.com", "c@d.com"]);
    expect(rows.every((r) => r.status === SEND_STATUS.SENT)).toBe(true);
    expect(rows.every((r) => r.provider === "resend")).toBe(true);
  });

  it("logs a failed row carrying the provider error when every provider is down", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("down", { status: 500 }));
    const key = await makeKey([SCOPES.RAW_SEND], 10);

    await send(
      handleRawSend,
      jsonRequest({ to: "a@b.com", subject: "hi", html: "<p>hi</p>" }, key.rawKey),
      (await store().getById(key.id))!
    );

    const [row] = await rowsForKey(key.id);
    expect(row!.status).toBe(SEND_STATUS.FAILED);
    expect(row!.error).toBeTruthy();
  });

  it("records per-recipient outcomes and the campaign id for a marketing batch", async () => {
    let call = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      call++;
      return call === 1 ? okProviderResponse() : new Response("down", { status: 500 });
    });
    const key = await makeKey([SCOPES.MARKETING_SEND], 10);

    await send(
      handleMarketingSend,
      jsonRequest(
        {
          template: "announcement",
          recipients: ["a@b.com", "c@d.com"],
          context: { headline: "News" },
          campaignId: "launch-1",
        },
        key.rawKey
      ),
      (await store().getById(key.id))!
    );

    const rows = await rowsForKey(key.id);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.status === SEND_STATUS.SENT)).toHaveLength(1);
    expect(rows.filter((r) => r.status === SEND_STATUS.FAILED)).toHaveLength(1);
    expect(rows.every((r) => r.campaign_id === "launch-1")).toBe(true);
    expect(rows.every((r) => r.template === "announcement")).toBe(true);
  });

  it("does not log anything when the request never reaches a provider", async () => {
    const key = await makeKey([SCOPES.MARKETING_SEND], 1);

    await send(
      handleMarketingSend,
      jsonRequest(
        { template: "announcement", recipients: ["a@b.com", "c@d.com"], context: { headline: "News" } },
        key.rawKey
      ),
      (await store().getById(key.id))!
    );

    expect(await rowsForKey(key.id), "a quota rejection is not a delivery attempt").toHaveLength(0);
  });
});

describe("admin send endpoints", () => {
  it("requires the admin token", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/sends");
    expect(res.status).toBe(401);
  });

  it("lists sends for the admin", async () => {
    const key = await makeKey(["*"]);
    await new SendLog(env.DB).record([
      { keyId: key.id, route: ROUTES.RAW_SEND, recipient: "a@b.com", provider: "resend", status: SEND_STATUS.SENT },
    ]);

    const res = await SELF.fetch(`https://mailbuddy.test/v1/admin/sends?keyId=${key.id}`, {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as { sends: Array<{ recipient: string }> };
    expect(body.sends).toHaveLength(1);
    expect(body.sends[0]!.recipient).toBe("a@b.com");
  });

  it("rejects a non-numeric limit", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/sends?limit=abc", {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(400);
  });

  it("rejects an unknown status filter", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/sends?status=maybe", {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(400);
  });

  it("405s a write against the sends endpoint", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/sends", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(405);
  });

  it("serves stats with a default window", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/sends/stats", {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as { windowMs: number; stats: { total: number } };
    expect(body.windowMs).toBe(24 * 60 * 60 * 1000);
    expect(typeof body.stats.total).toBe("number");
  });

  it("rejects a non-positive stats window", async () => {
    const res = await SELF.fetch("https://mailbuddy.test/v1/admin/sends/stats?windowMs=0", {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    expect(res.status).toBe(400);
  });
});
