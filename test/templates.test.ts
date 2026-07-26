import { describe, expect, it } from "vitest";
import { getTemplate, listTemplates } from "../src/templates/registry";
import { escapeHtml, sanitizeUrl } from "../src/utils/html";

describe("template registry", () => {
  it("exposes every template with a category", () => {
    const templates = listTemplates();
    expect(templates.length).toBeGreaterThan(0);
    for (const t of templates) {
      expect(["transactional", "marketing"]).toContain(t.category);
    }
  });

  it("returns undefined for an unknown name", () => {
    expect(getTemplate("no-such-template")).toBeUndefined();
  });

  it("registers names that match the exported template identity", () => {
    for (const { name } of listTemplates()) {
      expect(getTemplate(name)?.name).toBe(name);
    }
  });
});

describe("template rendering", () => {
  it("renders verify-email with both html and text parts", () => {
    const template = getTemplate("verify-email")!;
    const ctx = { company: "Orkait", verificationUrl: "https://example.com/verify?t=1" };

    const { html, text } = template.render(ctx);

    expect(html).toContain("https://example.com/verify?t=1");
    expect(text).toContain("https://example.com/verify?t=1");
    expect(text).not.toContain("<");
    expect(template.subject(ctx)).toContain("Orkait");
  });

  it("applies the schema default for expiryHours", () => {
    const template = getTemplate("password-reset")!;
    const { text } = template.render({ company: "Orkait", resetUrl: "https://example.com/r" });
    expect(text).toContain("1 hour");
  });

  it("rejects a context that fails the template schema", () => {
    const template = getTemplate("verify-email")!;
    expect(() => template.render({ company: "Orkait" })).toThrow();
  });

  it("rejects a non-url where the schema demands one", () => {
    const template = getTemplate("verify-email")!;
    expect(() => template.render({ company: "Orkait", verificationUrl: "javascript:alert(1)" })).toThrow();
  });

  it("escapes user-supplied values into the html body", () => {
    const template = getTemplate("verify-email")!;
    const { html } = template.render({
      company: "Orkait",
      userName: '<img src=x onerror="alert(1)">',
      verificationUrl: "https://example.com/v",
    });

    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });

  it("escapes newsletter item content", () => {
    const template = getTemplate("newsletter")!;
    const { html } = template.render({
      company: "Orkait",
      items: [{ title: "<script>bad()</script>", summary: "ok" }],
    });

    expect(html).not.toContain("<script>bad()");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("html utils", () => {
  it("escapes every character in the entity map", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#039;");
  });

  it("passes through http and https urls", () => {
    expect(sanitizeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(sanitizeUrl("http://example.com/")).toBe("http://example.com/");
  });

  it("rejects non-http schemes and garbage", () => {
    expect(sanitizeUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeUrl("data:text/html,<script>")).toBe("");
    expect(sanitizeUrl("not a url")).toBe("");
  });
});
