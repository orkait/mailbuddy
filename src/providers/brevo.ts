import { z } from "zod";
import { BaseEmailProvider } from "./base";
import type { EmailData, EmailResult } from "../types";
import { DEFAULT_API_URLS, EMAIL_PROVIDERS } from "../constants";
import { ensureArray } from "../utils/array";

const BrevoConfigSchema = z.object({
  apiKey: z.string().min(1),
  apiUrl: z.string().url().optional().default(DEFAULT_API_URLS.BREVO),
});

export type BrevoConfig = z.input<typeof BrevoConfigSchema>;

function parseAddress(raw: string): { email: string; name?: string } {
  const match = raw.match(/^\s*(.+?)\s*<\s*(.+?)\s*>\s*$/);
  if (match) return { name: match[1], email: match[2]! };
  return { email: raw.trim() };
}

function toBrevoAddresses(input: string | string[]): Array<{ email: string }> {
  return ensureArray(input).map((email) => ({ email }));
}

export class BrevoProvider extends BaseEmailProvider {
  private apiUrl: string;

  constructor(config: BrevoConfig) {
    const validated = BrevoConfigSchema.parse(config);
    super(validated, EMAIL_PROVIDERS.BREVO);
    this.apiUrl = validated.apiUrl;
  }

  async send(emailData: EmailData): Promise<EmailResult> {
    try {
      const payload: Record<string, unknown> = {
        sender: parseAddress(emailData.from),
        to: toBrevoAddresses(emailData.to),
        subject: emailData.subject,
        htmlContent: emailData.html,
      };

      if (emailData.text) payload.textContent = emailData.text;
      if (emailData.replyTo) payload.replyTo = { email: emailData.replyTo };
      if (emailData.cc) payload.cc = toBrevoAddresses(emailData.cc);
      if (emailData.bcc) payload.bcc = toBrevoAddresses(emailData.bcc);
      if (emailData.headers) payload.headers = emailData.headers;
      if (emailData.tags) payload.tags = emailData.tags.map((t) => `${t.name}:${t.value}`);

      const response = await fetch(`${this.apiUrl}/v3/smtp/email`, {
        method: "POST",
        headers: {
          "api-key": this.config.apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        return {
          success: false,
          error: `Brevo API error: ${response.status} - ${errorText}`,
          provider: this.providerName,
        };
      }

      const result = (await response.json()) as { messageId?: string };
      return { success: true, messageId: result.messageId, provider: this.providerName };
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
      const response = await fetch(`${this.apiUrl}/v3/account`, {
        method: "GET",
        headers: { "api-key": this.config.apiKey },
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
