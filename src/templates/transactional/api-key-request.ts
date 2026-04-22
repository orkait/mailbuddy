import { z } from "zod";
import { createTemplate } from "../base";
import { escapeHtml } from "../../utils/html";
import { paragraph, wrapLayout } from "../layout";

const ApiKeyRequestContextSchema = z.object({
  company: z.string(),
  requesterName: z.string(),
  requesterEmail: z.string().email(),
  requesterCompany: z.string().optional(),
  useCase: z.string(),
  product: z.string().optional(),
  origin: z.string().optional(),
  submittedAt: z.string().optional(),
  accentColor: z.string().optional(),
});

export type ApiKeyRequestContext = z.infer<typeof ApiKeyRequestContextSchema>;

export const apiKeyRequestTemplate = createTemplate(
  "api-key-request",
  "transactional",
  ApiKeyRequestContextSchema,
  (ctx) => `${ctx.product ?? "API"} key request: ${ctx.requesterName} (${ctx.useCase})`,
  (ctx) => {
    const row = (label: string, value: string) =>
      `<tr>
        <td style="padding:8px 12px;border-bottom:1px solid #eeeeee;color:#6b6b6b;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;text-transform:uppercase;letter-spacing:0.06em;width:140px;vertical-align:top;">${escapeHtml(label)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #eeeeee;color:#1a1a1a;font-size:14px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;word-break:break-all;">${escapeHtml(value)}</td>
      </tr>`;

    const submitted = ctx.submittedAt ?? new Date().toISOString();
    const product = ctx.product ?? "API";

    const content = `
      ${paragraph(`New <strong>${escapeHtml(product)}</strong> key request received.`)}
      <table role="presentation" style="width:100%;border-collapse:collapse;margin:16px 0 8px 0;border:1px solid #eeeeee;border-radius:8px;overflow:hidden;">
        ${row("Name", ctx.requesterName)}
        ${row("Email", ctx.requesterEmail)}
        ${row("Company", ctx.requesterCompany || "—")}
        ${row("Use case", ctx.useCase)}
        ${row("Origin", ctx.origin || "—")}
        ${row("Submitted", submitted)}
      </table>
      ${paragraph("Reply to this email to respond directly to the requester.", true)}
    `;

    const html = wrapLayout(content, {
      company: ctx.company,
      accentColor: ctx.accentColor,
      preheader: `${product} key request from ${ctx.requesterName}`,
    });

    const text = `New ${product} key request

Name:      ${ctx.requesterName}
Email:     ${ctx.requesterEmail}
Company:   ${ctx.requesterCompany || "—"}
Use case:  ${ctx.useCase}
Origin:    ${ctx.origin || "—"}
Submitted: ${submitted}

Reply to this email to respond directly to the requester.`;

    return { html, text };
  }
);
