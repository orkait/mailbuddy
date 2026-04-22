import { z } from "zod";
import { BaseEmailProvider } from "./base";
import type { EmailData, EmailResult } from "../types";
import { DEFAULT_API_URLS, EMAIL_PROVIDERS } from "../constants";
import { ensureArray } from "../utils/array";

const SendGridConfigSchema = z.object({
  apiKey: z.string().min(1),
  apiUrl: z.string().url().optional().default(DEFAULT_API_URLS.SENDGRID),
});

export type SendGridConfig = z.input<typeof SendGridConfigSchema>;

function parseFromField(from: string): { email: string; name?: string } {
  const match = from.match(/^\s*(.+?)\s*<\s*(.+?)\s*>\s*$/);
  if (match) return { name: match[1], email: match[2]! };
  return { email: from.trim() };
}

export class SendGridProvider extends BaseEmailProvider {
  private apiUrl: string;

  constructor(config: SendGridConfig) {
    const validated = SendGridConfigSchema.parse(config);
    super(validated, EMAIL_PROVIDERS.SENDGRID);
    this.apiUrl = validated.apiUrl;
  }

  async send(emailData: EmailData): Promise<EmailResult> {
    try {
      const payload = {
        personalizations: [
          {
            to: ensureArray(emailData.to).map((email) => ({ email })),
            ...(emailData.cc && { cc: ensureArray(emailData.cc).map((email) => ({ email })) }),
            ...(emailData.bcc && { bcc: ensureArray(emailData.bcc).map((email) => ({ email })) }),
          },
        ],
        from: parseFromField(emailData.from),
        subject: emailData.subject,
        content: [
          ...(emailData.text ? [{ type: "text/plain", value: emailData.text }] : []),
          { type: "text/html", value: emailData.html },
        ],
        ...(emailData.replyTo && { reply_to: { email: emailData.replyTo } }),
        ...(emailData.headers && { headers: emailData.headers }),
        ...(emailData.tags && { categories: emailData.tags.map((t) => `${t.name}:${t.value}`) }),
      };

      const response = await fetch(`${this.apiUrl}/v3/mail/send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        return {
          success: false,
          error: `SendGrid API error: ${response.status} - ${errorText}`,
          provider: this.providerName,
        };
      }

      const messageId = response.headers.get("X-Message-Id") || undefined;
      return { success: true, messageId, provider: this.providerName };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
        provider: this.providerName,
      };
    }
  }

  async verify(): Promise<boolean> {
    try {
      const response = await fetch(`${this.apiUrl}/v3/scopes`, {
        method: "GET",
        headers: { Authorization: `Bearer ${this.config.apiKey}` },
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
