import { describe, expect, it } from "vitest";
import { getTemplate } from "../src/templates/registry";

const template = () => getTemplate("primary-announcement")!;

const base = {
  company: "Orkait",
  senderName: "Alex",
  subject: "Quick update on what we shipped this week",
  bodyParagraphs: ["We pushed a few changes.", "Nothing needed from you."],
};

describe("primary-announcement registration", () => {
  it("is registered as a marketing template", () => {
    expect(template().category).toBe("marketing");
  });

  it("uses the supplied subject verbatim", () => {
    expect(template().subject(base)).toBe(base.subject);
  });
});

describe("primary-announcement structure", () => {
  it("emits no table, card, or hero shell", () => {
    const { html } = template().render(base);
    for (const marker of ["<table", "<td", "role=\"presentation\"", "border-radius:10px"]) {
      expect(html, `must not contain ${marker}`).not.toContain(marker);
    }
  });

  it("emits no images", () => {
    const { html } = template().render(base);
    expect(html).not.toContain("<img");
  });

  it("keeps the link count at or below two", () => {
    const { html } = template().render({
      ...base,
      ctaLabel: "See the changelog",
      ctaUrl: "https://example.com/changelog",
      unsubscribeUrl: "https://example.com/u",
    });
    expect((html.match(/<a /g) ?? []).length).toBeLessThanOrEqual(2);
  });

  it("emits no links at all when neither cta nor unsubscribe is given", () => {
    expect(template().render(base).html).not.toContain("<a ");
  });

  it("reads as a personal message, not a broadcast", () => {
    const { html } = template().render({ ...base, userName: "Ada" });
    expect(html).toContain("Hi Ada,");
    expect(html).toContain("Alex");
  });

  it("falls back to a neutral greeting without a name", () => {
    expect(template().render(base).html).toContain("Hi there,");
  });
});

describe("primary-announcement text part", () => {
  it("ships a plain-text body carrying the same content", () => {
    const { text } = template().render(base);
    expect(text).toContain("We pushed a few changes.");
    expect(text).toContain("Nothing needed from you.");
    expect(text).not.toContain("<");
  });

  it("includes the cta as a bare url", () => {
    const { text } = template().render({
      ...base,
      ctaLabel: "See the changelog",
      ctaUrl: "https://example.com/changelog",
    });
    expect(text).toContain("See the changelog: https://example.com/changelog");
  });

  it("appends the unsubscribe line only when a url is supplied", () => {
    expect(template().render(base).text).not.toContain("Unsubscribe:");
    expect(
      template().render({ ...base, unsubscribeUrl: "https://example.com/u" }).text
    ).toContain("Unsubscribe: https://example.com/u");
  });

  it("signs off with the sender name", () => {
    expect(template().render(base).text).toMatch(/Best,\nAlex$/);
    expect(template().render({ ...base, signOff: "Cheers" }).text).toMatch(/Cheers,\nAlex$/);
  });
});

describe("primary-announcement validation", () => {
  it("escapes html in caller-supplied copy", () => {
    const { html } = template().render({
      ...base,
      userName: "<script>alert(1)</script>",
      bodyParagraphs: ["<img src=x onerror=alert(1)>"],
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("rejects a non-http cta url", () => {
    expect(() =>
      template().render({ ...base, ctaLabel: "Go", ctaUrl: "javascript:alert(1)" })
    ).toThrow();
  });

  it("requires at least one body paragraph", () => {
    expect(() => template().render({ ...base, bodyParagraphs: [] })).toThrow();
  });

  it("caps the body at six paragraphs", () => {
    expect(() =>
      template().render({ ...base, bodyParagraphs: Array.from({ length: 7 }, () => "x") })
    ).toThrow();
  });

  it("requires a sender name", () => {
    expect(() => template().render({ ...base, senderName: "" })).toThrow();
  });
});
