import { z } from "zod";
import { HttpUrlSchema } from "../../types";
import { createTemplate } from "../base";
import { escapeHtml } from "../../utils/html";
import { paragraph, wrapLayout } from "../layout";

const NewsletterItemSchema = z.object({
  title: z.string(),
  summary: z.string(),
  url: HttpUrlSchema.optional(),
  tag: z.string().optional(),
});

const NewsletterContextSchema = z.object({
  company: z.string(),
  userName: z.string().optional(),
  issue: z.string().optional(),
  intro: z.string().optional(),
  items: z.array(NewsletterItemSchema).min(1).max(12),
  footerNote: z.string().optional(),
  unsubscribeUrl: HttpUrlSchema.optional(),
  accentColor: z.string().optional(),
});

export type NewsletterContext = z.infer<typeof NewsletterContextSchema>;

export const newsletterTemplate = createTemplate(
  "newsletter",
  "marketing",
  NewsletterContextSchema,
  (ctx) => (ctx.issue ? `${ctx.company} — ${ctx.issue}` : `${ctx.company} newsletter`),
  (ctx) => {
    const greeting = ctx.userName ? `Hi ${escapeHtml(ctx.userName)},` : "Hi there,";
    const accent = ctx.accentColor ?? "#0066FF";

    const issueLabel = ctx.issue
      ? `<div style="font-size:12px;font-weight:700;color:${accent};text-transform:uppercase;letter-spacing:0.1em;margin-bottom:12px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${escapeHtml(ctx.issue)}</div>`
      : "";

    const items = ctx.items.map((item) => {
      const tag = item.tag
        ? `<span style="display:inline-block;margin-right:8px;padding:2px 8px;background-color:${accent}15;color:${accent};border-radius:4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;vertical-align:middle;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${escapeHtml(item.tag)}</span>`
        : "";

      const title = item.url
        ? `<a href="${escapeHtml(item.url)}" style="color:#1a1a1a;text-decoration:none;border-bottom:1px solid ${accent}60;">${escapeHtml(item.title)}</a>`
        : escapeHtml(item.title);

      return `
        <tr>
          <td style="padding:16px 0;border-bottom:1px solid #eeeeee;">
            ${tag}
            <div style="font-size:17px;font-weight:700;color:#1a1a1a;margin:4px 0 6px 0;line-height:1.35;letter-spacing:-0.01em;">${title}</div>
            <div style="font-size:14px;color:#666666;line-height:1.55;">${escapeHtml(item.summary)}</div>
          </td>
        </tr>`;
    }).join("");

    const content = `
      ${issueLabel}
      ${paragraph(greeting)}
      ${ctx.intro ? paragraph(escapeHtml(ctx.intro)) : ""}
      <table role="presentation" style="width:100%;border-collapse:collapse;margin:8px 0;">
        ${items}
      </table>
    `;

    const html = wrapLayout(content, {
      company: ctx.company,
      accentColor: accent,
      preheader: ctx.intro ?? `${ctx.company} newsletter`,
      footerNote: ctx.footerNote,
      unsubscribeUrl: ctx.unsubscribeUrl,
    });

    const itemsText = ctx.items.map((it, i) => {
      const tag = it.tag ? `[${it.tag}] ` : "";
      return `${i + 1}. ${tag}${it.title}\n   ${it.summary}${it.url ? `\n   ${it.url}` : ""}`;
    }).join("\n\n");

    const text = `${ctx.issue ?? `${ctx.company} newsletter`}

${greeting}
${ctx.intro ? `\n${ctx.intro}\n` : ""}
${itemsText}

© ${new Date().getFullYear()} ${ctx.company}. All rights reserved.${ctx.unsubscribeUrl ? `\nUnsubscribe: ${ctx.unsubscribeUrl}` : ""}`;

    return { html, text };
  }
);
