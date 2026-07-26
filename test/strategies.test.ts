import { describe, expect, it } from "vitest";
import {
  FailoverStrategy,
  PriorityStrategy,
  RoundRobinStrategy,
  SingleProviderStrategy,
  buildStrategy,
} from "../src/strategies";
import { BaseEmailProvider } from "../src/providers";
import type { EmailData, EmailResult } from "../src/types";

class FakeProvider extends BaseEmailProvider {
  calls = 0;
  constructor(
    name: string,
    private outcome: "ok" | "fail"
  ) {
    super({ apiKey: "fake" }, name);
  }
  async send(_data: EmailData): Promise<EmailResult> {
    this.calls++;
    return this.outcome === "ok"
      ? { success: true, messageId: `${this.providerName}-1`, provider: this.providerName }
      : { success: false, error: "boom", provider: this.providerName };
  }
  async verify(): Promise<boolean> {
    return true;
  }
}

const email: EmailData = {
  to: "a@b.com",
  from: "c@d.com",
  subject: "s",
  html: "<p>h</p>",
};

describe("SingleProviderStrategy", () => {
  it("uses the first provider and never falls through", async () => {
    const first = new FakeProvider("first", "fail");
    const second = new FakeProvider("second", "ok");

    const result = await new SingleProviderStrategy().send(email, [first, second]);

    expect(result.success).toBe(false);
    expect(second.calls).toBe(0);
  });

  it("reports no providers rather than throwing", async () => {
    const result = await new SingleProviderStrategy().send(email, []);
    expect(result.success).toBe(false);
    expect(result.provider).toBe("none");
  });
});

describe("FailoverStrategy", () => {
  it("walks the chain until one succeeds", async () => {
    const a = new FakeProvider("a", "fail");
    const b = new FakeProvider("b", "fail");
    const c = new FakeProvider("c", "ok");

    const result = await new FailoverStrategy().send(email, [a, b, c]);

    expect(result.success).toBe(true);
    expect(result.provider).toBe("c");
    expect([a.calls, b.calls, c.calls]).toEqual([1, 1, 1]);
  });

  it("stops at the first success", async () => {
    const a = new FakeProvider("a", "ok");
    const b = new FakeProvider("b", "ok");

    await new FailoverStrategy().send(email, [a, b]);

    expect(b.calls).toBe(0);
  });

  it("aggregates every provider error when all fail", async () => {
    const a = new FakeProvider("a", "fail");
    const b = new FakeProvider("b", "fail");

    const result = await new FailoverStrategy().send(email, [a, b]);

    expect(result.success).toBe(false);
    expect(result.error).toContain("a: boom");
    expect(result.error).toContain("b: boom");
  });
});

describe("RoundRobinStrategy", () => {
  it("rotates across calls instead of pinning the first provider", async () => {
    const a = new FakeProvider("a", "ok");
    const b = new FakeProvider("b", "ok");
    const strategy = new RoundRobinStrategy();

    await strategy.send(email, [a, b]);
    await strategy.send(email, [a, b]);

    expect(a.calls).toBe(1);
    expect(b.calls).toBe(1);
  });
});

describe("PriorityStrategy", () => {
  it("moves to the next provider once the first hits its cap", async () => {
    const a = new FakeProvider("a", "ok");
    const b = new FakeProvider("b", "ok");
    const strategy = new PriorityStrategy({ a: 1 });

    await strategy.send(email, [a, b]);
    await strategy.send(email, [a, b]);

    expect(a.calls).toBe(1);
    expect(b.calls).toBe(1);
  });

  it("clears usage once the window rolls, so caps do not brick the strategy", async () => {
    const a = new FakeProvider("a", "ok");
    const strategy = new PriorityStrategy({ a: 1 }, 0);

    await strategy.send(email, [a]);
    await strategy.send(email, [a]);

    expect(a.calls, "a zero-length window resets usage on every send").toBe(2);
  });

  it("reports exhaustion when every provider is capped", async () => {
    const a = new FakeProvider("a", "ok");
    const strategy = new PriorityStrategy({ a: 1 });

    await strategy.send(email, [a]);
    const result = await strategy.send(email, [a]);

    expect(result.success).toBe(false);
    expect(result.provider).toBe("priority");
  });
});

describe("buildStrategy", () => {
  it("returns the same instance for the same config so counters persist across requests", () => {
    const first = buildStrategy("roundrobin", "{}");
    const second = buildStrategy("roundrobin", "{}");
    expect(first).toBe(second);
  });

  it("keeps distinct instances for distinct configs", () => {
    const a = buildStrategy("priority", '{"resend":1}');
    const b = buildStrategy("priority", '{"resend":2}');
    expect(a).not.toBe(b);
  });

  it("preserves round-robin rotation across separate buildStrategy calls", async () => {
    const a = new FakeProvider("a", "ok");
    const b = new FakeProvider("b", "ok");

    await buildStrategy("roundrobin", "rotation-test").send(email, [a, b]);
    await buildStrategy("roundrobin", "rotation-test").send(email, [a, b]);

    expect([a.calls, b.calls], "per-request construction would make this [2, 0]").toEqual([1, 1]);
  });

  it("falls back to single for an unknown strategy name", () => {
    expect(buildStrategy("nonsense", "{}")).toBeInstanceOf(SingleProviderStrategy);
  });

  it("survives malformed PROVIDER_LIMITS json", () => {
    expect(buildStrategy("priority", "{not json")).toBeInstanceOf(PriorityStrategy);
  });
});
