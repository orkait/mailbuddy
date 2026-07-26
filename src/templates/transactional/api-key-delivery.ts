import { z } from "zod";
import { HttpUrlSchema } from "../../types";
import { createTemplate } from "../base";
import { escapeHtml } from "../../utils/html";
import { paragraph, wrapLayout } from "../layout";

const ApiKeyDeliveryContextSchema = z.object({
  company: z.string(),
  userName: z.string().optional(),
  apiKey: z.string().min(1),
  product: z.string(),
  docsUrl: HttpUrlSchema.optional(),
  playgroundUrl: HttpUrlSchema.optional(),
  quotaSummary: z.string().optional(),
  accentColor: z.string().optional(),
});

export type ApiKeyDeliveryContext = z.infer<typeof ApiKeyDeliveryContextSchema>;

export const apiKeyDeliveryTemplate = createTemplate(
  "api-key-delivery",
  "transactional",
  ApiKeyDeliveryContextSchema,
  (ctx) => `Your ${ctx.product} API key is ready`,
  (ctx) => {
    const greeting = ctx.userName ? `Hi ${escapeHtml(ctx.userName)},` : "Hi there,";

    const keyBlock = `
      <div style="margin:20px 0;padding:18px;background-color:#0f0f10;border-radius:8px;border:1px solid #2a2a2e;">
        <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:8px;">API Key</div>
        <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:14px;color:#ffffff;word-break:break-all;">${escapeHtml(ctx.apiKey)}</div>
      </div>`;

    const links: string[] = [];
    if (ctx.playgroundUrl) {
      links.push(`<a href="${escapeHtml(ctx.playgroundUrl)}" style="color:#0066FF;text-decoration:underline;font-weight:600;">Try in Playground</a>`);
    }
    if (ctx.docsUrl) {
      links.push(`<a href="${escapeHtml(ctx.docsUrl)}" style="color:#0066FF;text-decoration:underline;font-weight:600;">Read the docs</a>`);
    }

    const content = `
      ${paragraph(greeting)}
      ${paragraph(`Your <strong>${escapeHtml(ctx.product)}</strong> API key is ready. Keep it private - treat it like a password.`)}
      ${keyBlock}
      ${ctx.quotaSummary ? paragraph(`Plan: ${escapeHtml(ctx.quotaSummary)}`, true) : ""}
      ${links.length ? paragraph(links.join(" &nbsp;·&nbsp; ")) : ""}
      ${paragraph("Reply to this email if you need anything - we actually read these.", true)}
    `;

    const html = wrapLayout(content, {
      company: ctx.company,
      accentColor: ctx.accentColor,
      preheader: `Your ${ctx.product} API key is ready`,
    });

    const text = `${greeting}

Your ${ctx.product} API key is ready. Keep it private.

API KEY:
${ctx.apiKey}

${ctx.quotaSummary ? `Plan: ${ctx.quotaSummary}\n\n` : ""}${ctx.playgroundUrl ? `Playground: ${ctx.playgroundUrl}\n` : ""}${ctx.docsUrl ? `Docs: ${ctx.docsUrl}\n` : ""}
Reply to this email if you need anything.

© ${new Date().getFullYear()} ${ctx.company}. All rights reserved.`;

    return { html, text };
  }
);
