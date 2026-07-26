import { z } from "zod";
import { HttpUrlSchema } from "../../types";
import { createTemplate } from "../base";
import { escapeHtml } from "../../utils/html";
import { ctaButton, linkFallback, paragraph, wrapLayout } from "../layout";
import { DEFAULT_EXPIRY_HOURS } from "../../constants";

const PasswordResetContextSchema = z.object({
  company: z.string(),
  userName: z.string().optional(),
  resetUrl: HttpUrlSchema,
  expiryHours: z.number().optional().default(DEFAULT_EXPIRY_HOURS.PASSWORD_RESET),
  accentColor: z.string().optional().default("#FF6B6B"),
});

export type PasswordResetContext = z.infer<typeof PasswordResetContextSchema>;

export const passwordResetTemplate = createTemplate(
  "password-reset",
  "transactional",
  PasswordResetContextSchema,
  (ctx) => `Reset your ${ctx.company} password`,
  (ctx) => {
    const greeting = ctx.userName ? `Hi ${escapeHtml(ctx.userName)},` : "Hi there,";
    const content = `
      ${paragraph(greeting)}
      ${paragraph("We received a request to reset your password. Click below to choose a new one:")}
      ${ctaButton("Reset Password", ctx.resetUrl, ctx.accentColor)}
      ${linkFallback(ctx.resetUrl)}
      ${paragraph(`This link expires in ${ctx.expiryHours} hour${ctx.expiryHours !== 1 ? "s" : ""}. If you didn't request this, ignore this email or contact support.`, true)}
    `;

    const html = wrapLayout(content, {
      company: ctx.company,
      accentColor: ctx.accentColor,
      preheader: `Reset your ${ctx.company} password`,
    });

    const text = `${greeting}

We received a request to reset your password for your ${ctx.company} account.

Reset it here:
${ctx.resetUrl}

This link expires in ${ctx.expiryHours} hour${ctx.expiryHours !== 1 ? "s" : ""}.

If you didn't request this, ignore this email.

© ${new Date().getFullYear()} ${ctx.company}. All rights reserved.`;

    return { html, text };
  }
);
