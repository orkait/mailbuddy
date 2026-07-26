import { z } from "zod";
import { HttpUrlSchema } from "../../types";
import { createTemplate } from "../base";
import { escapeHtml } from "../../utils/html";
import { ctaButton, paragraph, wrapLayout } from "../layout";

const WelcomeContextSchema = z.object({
  company: z.string(),
  userName: z.string().optional(),
  product: z.string(),
  tagline: z.string().optional(),
  nextSteps: z.array(z.object({ title: z.string(), description: z.string() })).max(5).optional(),
  ctaLabel: z.string().optional(),
  ctaUrl: HttpUrlSchema.optional(),
  unsubscribeUrl: HttpUrlSchema.optional(),
  accentColor: z.string().optional(),
});

export type WelcomeContext = z.infer<typeof WelcomeContextSchema>;

export const welcomeTemplate = createTemplate(
  "welcome",
  "marketing",
  WelcomeContextSchema,
  (ctx) => `Welcome to ${ctx.product}`,
  (ctx) => {
    const greeting = ctx.userName ? `Hi ${escapeHtml(ctx.userName)},` : "Hi there,";
    const tagline = ctx.tagline ? paragraph(`<strong>${escapeHtml(ctx.tagline)}</strong>`) : "";
    const accent = ctx.accentColor ?? "#0066FF";

    const steps = ctx.nextSteps?.map((s, i) => `
      <tr>
        <td style="padding:12px 0;border-bottom:1px solid #eeeeee;vertical-align:top;">
          <table role="presentation" style="border-collapse:collapse;width:100%;">
            <tr>
              <td style="width:32px;vertical-align:top;">
                <div style="width:24px;height:24px;border-radius:50%;background-color:${accent}15;color:${accent};font-size:12px;font-weight:700;text-align:center;line-height:24px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${i + 1}</div>
              </td>
              <td>
                <div style="font-size:15px;font-weight:600;color:#1a1a1a;margin-bottom:4px;">${escapeHtml(s.title)}</div>
                <div style="font-size:14px;color:#666666;line-height:1.55;">${escapeHtml(s.description)}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    `).join("") ?? "";

    const stepsTable = ctx.nextSteps?.length ? `
      <div style="margin:24px 0 0 0;">
        <div style="font-size:13px;font-weight:700;color:#6b6b6b;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">Get started</div>
        <table role="presentation" style="width:100%;border-collapse:collapse;">
          ${steps}
        </table>
      </div>` : "";

    const cta = ctx.ctaLabel && ctx.ctaUrl ? ctaButton(ctx.ctaLabel, ctx.ctaUrl, accent) : "";

    const content = `
      ${paragraph(greeting)}
      ${paragraph(`Welcome to <strong>${escapeHtml(ctx.product)}</strong>.`)}
      ${tagline}
      ${stepsTable}
      ${cta}
      ${paragraph("Questions? Hit reply - we read every email.", true)}
    `;

    const html = wrapLayout(content, {
      company: ctx.company,
      accentColor: accent,
      preheader: `Welcome to ${ctx.product}`,
      unsubscribeUrl: ctx.unsubscribeUrl,
    });

    const stepsText = ctx.nextSteps?.map((s, i) => `${i + 1}. ${s.title}\n   ${s.description}`).join("\n\n") ?? "";
    const text = `${greeting}

Welcome to ${ctx.product}.${ctx.tagline ? `\n\n${ctx.tagline}` : ""}

${stepsText ? `Get started:\n\n${stepsText}\n\n` : ""}${ctx.ctaLabel && ctx.ctaUrl ? `${ctx.ctaLabel}: ${ctx.ctaUrl}\n\n` : ""}Questions? Hit reply.

© ${new Date().getFullYear()} ${ctx.company}. All rights reserved.${ctx.unsubscribeUrl ? `\nUnsubscribe: ${ctx.unsubscribeUrl}` : ""}`;

    return { html, text };
  }
);
