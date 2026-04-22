import type { EmailData, EmailResult } from "../types";

export interface EmailProviderConfig {
  apiKey: string;
  [key: string]: unknown;
}

export abstract class BaseEmailProvider {
  protected config: EmailProviderConfig;
  protected providerName: string;

  constructor(config: EmailProviderConfig, providerName: string) {
    this.config = config;
    this.providerName = providerName;
  }

  abstract send(emailData: EmailData): Promise<EmailResult>;
  abstract verify(): Promise<boolean>;

  getName(): string {
    return this.providerName;
  }
}
