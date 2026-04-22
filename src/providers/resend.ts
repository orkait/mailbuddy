import { z } from "zod";
import { BaseEmailProvider } from "./base";
import type { EmailData, EmailResult } from "../types";
import { DEFAULT_API_URLS, EMAIL_PROVIDERS } from "../constants";
import { ensureArray } from "../utils/array";

const ResendConfigSchema = z.object({
  apiKey: z.string().min(1),
  apiUrl: z.string().url().optional().default(DEFAULT_API_URLS.RESEND),
});

export type ResendConfig = z.input<typeof ResendConfigSchema>;

export class ResendProvider extends BaseEmailProvider {
  private apiUrl: string;

  constructor(config: ResendConfig) {
    const validated = ResendConfigSchema.parse(config);
    super(validated, EMAIL_PROVIDERS.RESEND);
    this.apiUrl = validated.apiUrl;
  }

  async send(emailData: EmailData): Promise<EmailResult> {
    try {
      const payload = {
        from: emailData.from,
        to: ensureArray(emailData.to),
        subject: emailData.subject,
        html: emailData.html,
        ...(emailData.text && { text: emailData.text }),
        ...(emailData.replyTo && { reply_to: emailData.replyTo }),
        ...(emailData.cc && { cc: ensureArray(emailData.cc) }),
        ...(emailData.bcc && { bcc: ensureArray(emailData.bcc) }),
        ...(emailData.headers && { headers: emailData.headers }),
        ...(emailData.tags && { tags: emailData.tags }),
      };

      const response = await fetch(`${this.apiUrl}/emails`, {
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
          error: `Resend API error: ${response.status} - ${errorText}`,
          provider: this.providerName,
        };
      }

      const result = (await response.json()) as { id: string };
      return { success: true, messageId: result.id, provider: this.providerName };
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
      const response = await fetch(`${this.apiUrl}/api-keys`, {
        method: "GET",
        headers: { Authorization: `Bearer ${this.config.apiKey}` },
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
