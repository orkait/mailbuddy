import { z } from "zod";
import { HttpUrlSchema } from "../../types";
import { createTemplate } from "../base";
import { escapeHtml } from "../../utils/html";
import { ctaButton, linkFallback, paragraph, wrapLayout } from "../layout";
import { DEFAULT_EXPIRY_HOURS } from "../../constants";

const VerifyEmailContextSchema = z.object({
  company: z.string(),
  userName: z.string().optional(),
  verificationUrl: HttpUrlSchema,
  expiryHours: z.number().optional().default(DEFAULT_EXPIRY_HOURS.EMAIL_VERIFICATION),
  accentColor: z.string().optional(),
});

export type VerifyEmailContext = z.infer<typeof VerifyEmailContextSchema>;

export const verifyEmailTemplate = createTemplate(
  "verify-email",
  "transactional",
  VerifyEmailContextSchema,
  (ctx) => `Verify your email for ${ctx.company}`,
  (ctx) => {
    const greeting = ctx.userName ? `Hi ${escapeHtml(ctx.userName)},` : "Hi there,";
    const content = `
      ${paragraph(greeting)}
      ${paragraph("Thanks for signing up. Confirm your email to activate your account:")}
      ${ctaButton("Verify Email", ctx.verificationUrl, ctx.accentColor)}
      ${linkFallback(ctx.verificationUrl)}
      ${paragraph(`This link expires in ${ctx.expiryHours} hours. If you didn't create an account, ignore this email.`, true)}
    `;

    const html = wrapLayout(content, {
      company: ctx.company,
      accentColor: ctx.accentColor,
      preheader: `Verify your email for ${ctx.company}`,
    });

    const text = `${greeting}

Thanks for signing up with ${ctx.company}!

Verify your email:
${ctx.verificationUrl}

This link expires in ${ctx.expiryHours} hours.

If you didn't create an account, ignore this email.

© ${new Date().getFullYear()} ${ctx.company}. All rights reserved.`;

    return { html, text };
  }
);
