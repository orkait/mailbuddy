import { z } from "zod";
import { HttpUrlSchema } from "../../types";
import { createTemplate } from "../base";
import { escapeHtml } from "../../utils/html";
import { ctaButton, paragraph, wrapLayout } from "../layout";

const AnnouncementContextSchema = z.object({
  company: z.string(),
  userName: z.string().optional(),
  headline: z.string().min(1),
  subheadline: z.string().optional(),
  bodyHtml: z.string().optional(),
  bodyText: z.string().optional(),
  highlights: z.array(z.string()).max(6).optional(),
  ctaLabel: z.string().optional(),
  ctaUrl: HttpUrlSchema.optional(),
  imageUrl: HttpUrlSchema.optional(),
  imageAlt: z.string().optional(),
  unsubscribeUrl: HttpUrlSchema.optional(),
  accentColor: z.string().optional(),
});

export type AnnouncementContext = z.infer<typeof AnnouncementContextSchema>;

export const announcementTemplate = createTemplate(
  "announcement",
  "marketing",
  AnnouncementContextSchema,
  (ctx) => ctx.headline,
  (ctx) => {
    const greeting = ctx.userName ? `Hi ${escapeHtml(ctx.userName)},` : "Hi there,";
    const accent = ctx.accentColor ?? "#0066FF";

    const image = ctx.imageUrl ? `
      <div style="margin:20px 0;">
        <img src="${escapeHtml(ctx.imageUrl)}" alt="${escapeHtml(ctx.imageAlt ?? ctx.headline)}" style="display:block;width:100%;max-width:520px;height:auto;border-radius:8px;border:1px solid #eeeeee;">
      </div>` : "";

    const headline = `
      <h2 style="margin:0 0 12px 0;font-size:26px;font-weight:700;color:#1a1a1a;line-height:1.2;letter-spacing:-0.02em;">${escapeHtml(ctx.headline)}</h2>
      ${ctx.subheadline ? `<p style="margin:0 0 20px 0;font-size:16px;color:#666666;line-height:1.5;">${escapeHtml(ctx.subheadline)}</p>` : ""}
    `;

    const body = ctx.bodyHtml ?? (ctx.bodyText ? paragraph(escapeHtml(ctx.bodyText)) : "");

    const highlightsList = ctx.highlights?.length ? `
      <ul style="margin:16px 0 24px 0;padding:0 0 0 20px;color:#333333;font-size:15px;line-height:1.7;">
        ${ctx.highlights.map((h) => `<li style="margin:4px 0;">${escapeHtml(h)}</li>`).join("")}
      </ul>` : "";

    const cta = ctx.ctaLabel && ctx.ctaUrl ? ctaButton(ctx.ctaLabel, ctx.ctaUrl, accent) : "";

    const content = `
      ${paragraph(greeting)}
      ${headline}
      ${image}
      ${body}
      ${highlightsList}
      ${cta}
    `;

    const html = wrapLayout(content, {
      company: ctx.company,
      accentColor: accent,
      preheader: ctx.subheadline ?? ctx.headline,
      unsubscribeUrl: ctx.unsubscribeUrl,
    });

    const highlightsText = ctx.highlights?.map((h) => `  • ${h}`).join("\n") ?? "";
    const text = `${greeting}

${ctx.headline}
${ctx.subheadline ? `${ctx.subheadline}\n` : ""}
${ctx.bodyText ?? ""}
${highlightsText ? `\n${highlightsText}\n` : ""}${ctx.ctaLabel && ctx.ctaUrl ? `\n${ctx.ctaLabel}: ${ctx.ctaUrl}\n` : ""}
© ${new Date().getFullYear()} ${ctx.company}. All rights reserved.${ctx.unsubscribeUrl ? `\nUnsubscribe: ${ctx.unsubscribeUrl}` : ""}`;

    return { html, text };
  }
);
