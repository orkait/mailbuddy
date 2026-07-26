import { z } from "zod";
import { HttpUrlSchema } from "../../types";
import { createTemplate } from "../base";
import { escapeHtml } from "../../utils/html";

/**
 * Deliberately bypasses wrapLayout. The tabbed inbox classifiers read structural
 * signals - table shells, hero bars, image density, link count - as promotional.
 * This template emits the plain block a person would send from a mail client, so
 * it must not gain a card, a header bar, or a logo.
 */
const PrimaryAnnouncementSchema = z.object({
  company: z.string(),
  senderName: z.string().min(1),
  userName: z.string().optional(),
  subject: z.string().min(1),
  bodyParagraphs: z.array(z.string().min(1)).min(1).max(6),
  ctaLabel: z.string().optional(),
  ctaUrl: HttpUrlSchema.optional(),
  signOff: z.string().optional(),
  unsubscribeUrl: HttpUrlSchema.optional(),
});

export type PrimaryAnnouncementContext = z.infer<typeof PrimaryAnnouncementSchema>;

const BODY_STYLE =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#111111;";
const PARAGRAPH_STYLE = "margin:0 0 16px 0;";
const LINK_STYLE = "color:#0066cc;";

export const primaryAnnouncementTemplate = createTemplate(
  "primary-announcement",
  "marketing",
  PrimaryAnnouncementSchema,
  (ctx) => ctx.subject,
  (ctx) => {
    const greeting = ctx.userName ? `Hi ${escapeHtml(ctx.userName)},` : "Hi there,";
    const signOff = ctx.signOff ?? "Best";

    const paragraphs = ctx.bodyParagraphs
      .map((p) => `<p style="${PARAGRAPH_STYLE}">${escapeHtml(p)}</p>`)
      .join("\n        ");

    const cta =
      ctx.ctaLabel && ctx.ctaUrl
        ? `<p style="${PARAGRAPH_STYLE}"><a href="${escapeHtml(ctx.ctaUrl)}" style="${LINK_STYLE}">${escapeHtml(ctx.ctaLabel)}</a></p>`
        : "";

    const footer = ctx.unsubscribeUrl
      ? `<p style="margin:24px 0 0 0;font-size:12px;color:#777777;">Not interested? <a href="${escapeHtml(ctx.unsubscribeUrl)}" style="color:#777777;">Unsubscribe</a>.</p>`
      : "";

    const html = `<div style="${BODY_STYLE}">
        <p style="${PARAGRAPH_STYLE}">${greeting}</p>
        ${paragraphs}
        ${cta}
        <p style="${PARAGRAPH_STYLE}">${escapeHtml(signOff)},<br>${escapeHtml(ctx.senderName)}</p>
        ${footer}
      </div>`;

    const textParts = [
      ctx.userName ? `Hi ${ctx.userName},` : "Hi there,",
      "",
      ctx.bodyParagraphs.join("\n\n"),
      "",
      ctx.ctaLabel && ctx.ctaUrl ? `${ctx.ctaLabel}: ${ctx.ctaUrl}\n` : "",
      `${signOff},`,
      ctx.senderName,
    ];

    if (ctx.unsubscribeUrl) {
      textParts.push("", "---", `Unsubscribe: ${ctx.unsubscribeUrl}`);
    }

    return { html, text: textParts.filter((part) => part !== "").join("\n") };
  }
);
