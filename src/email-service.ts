import { z } from "zod";
import type { BaseEmailProvider } from "./providers";
import type { EmailStrategy } from "./strategies";
import { SingleProviderStrategy } from "./strategies";
import type { EmailData, EmailResult } from "./types";
import type { EmailTemplate } from "./templates/base";
import { BaseEmailSchema } from "./types";
import { VALIDATION_PROVIDER } from "./constants";

export interface EmailServiceConfig {
  providers: BaseEmailProvider[];
  strategy?: EmailStrategy;
  defaultFrom?: string;
  defaultReplyTo?: string;
}

export class EmailService {
  private providers: BaseEmailProvider[];
  private strategy: EmailStrategy;
  private defaultFrom?: string;
  private defaultReplyTo?: string;

  constructor(config: EmailServiceConfig) {
    if (config.providers.length === 0) {
      throw new Error("At least one provider is required");
    }
    this.providers = config.providers;
    this.strategy = config.strategy ?? new SingleProviderStrategy();
    this.defaultFrom = config.defaultFrom;
    this.defaultReplyTo = config.defaultReplyTo;
  }

  async send(emailData: Partial<EmailData>): Promise<EmailResult> {
    let validated: EmailData;
    try {
      validated = BaseEmailSchema.parse({
        ...emailData,
        from: emailData.from ?? this.defaultFrom,
        replyTo: emailData.replyTo ?? this.defaultReplyTo,
      });
    } catch (error) {
      const message =
        error instanceof z.ZodError
          ? error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", ")
          : "Invalid email data";
      return { success: false, error: message, provider: VALIDATION_PROVIDER };
    }
    return this.strategy.send(validated, this.providers);
  }

  async sendWithTemplate(
    template: EmailTemplate,
    context: unknown,
    emailData: Omit<Partial<EmailData>, "html" | "text" | "subject"> & { subject?: string }
  ): Promise<EmailResult> {
    let rendered: { html: string; text: string };
    let derivedSubject: string;
    try {
      rendered = template.render(context);
      derivedSubject = template.subject(context);
    } catch (error) {
      const message =
        error instanceof z.ZodError
          ? error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", ")
          : error instanceof Error
            ? error.message
            : "Template render failed";
      return { success: false, error: `Template '${template.name}' - ${message}`, provider: VALIDATION_PROVIDER };
    }

    return this.send({
      ...emailData,
      subject: emailData.subject ?? derivedSubject,
      html: rendered.html,
      text: rendered.text,
    });
  }

  getProviders(): BaseEmailProvider[] {
    return [...this.providers];
  }
}
