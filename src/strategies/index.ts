import type { BaseEmailProvider } from "../providers";
import type { EmailData, EmailResult } from "../types";
import { EMAIL_ERRORS, STRATEGIES } from "../constants";
import { isNotEmpty } from "../utils/array";

export interface EmailStrategy {
  send(emailData: EmailData, providers: BaseEmailProvider[]): Promise<EmailResult>;
}

function noProviders(): EmailResult {
  return { success: false, error: EMAIL_ERRORS.NO_PROVIDERS, provider: "none" };
}

export class SingleProviderStrategy implements EmailStrategy {
  async send(emailData: EmailData, providers: BaseEmailProvider[]): Promise<EmailResult> {
    if (!isNotEmpty(providers)) return noProviders();
    const provider = providers[0];
    if (!provider) return noProviders();
    return provider.send(emailData);
  }
}

export class FailoverStrategy implements EmailStrategy {
  async send(emailData: EmailData, providers: BaseEmailProvider[]): Promise<EmailResult> {
    if (!isNotEmpty(providers)) return noProviders();

    const errors: string[] = [];
    for (const provider of providers) {
      const result = await provider.send(emailData);
      if (result.success) return result;
      errors.push(`${provider.getName()}: ${result.error}`);
    }

    return {
      success: false,
      error: `${EMAIL_ERRORS.ALL_PROVIDERS_FAILED}: ${errors.join("; ")}`,
      provider: "failover",
    };
  }
}

export class RoundRobinStrategy implements EmailStrategy {
  private currentIndex = 0;

  async send(emailData: EmailData, providers: BaseEmailProvider[]): Promise<EmailResult> {
    if (!isNotEmpty(providers)) return noProviders();

    const provider = providers[this.currentIndex];
    if (!provider) return noProviders();

    this.currentIndex = (this.currentIndex + 1) % providers.length;
    const result = await provider.send(emailData);

    if (!result.success && providers.length > 1) {
      const nextProvider = providers[this.currentIndex];
      if (nextProvider) return nextProvider.send(emailData);
    }
    return result;
  }
}

export class PriorityStrategy implements EmailStrategy {
  private providerUsage: Map<string, number> = new Map();
  private providerLimits: Map<string, number>;

  constructor(limits: Record<string, number> = {}) {
    this.providerLimits = new Map(Object.entries(limits));
  }

  async send(emailData: EmailData, providers: BaseEmailProvider[]): Promise<EmailResult> {
    if (!isNotEmpty(providers)) return noProviders();

    for (const provider of providers) {
      const name = provider.getName();
      const usage = this.providerUsage.get(name) || 0;
      const limit = this.providerLimits.get(name) || Infinity;

      if (usage < limit) {
        const result = await provider.send(emailData);
        if (result.success) {
          this.providerUsage.set(name, usage + 1);
          return result;
        }
      }
    }

    return { success: false, error: EMAIL_ERRORS.ALL_PROVIDERS_EXHAUSTED, provider: "priority" };
  }

  resetUsage(): void {
    this.providerUsage.clear();
  }

  getUsage(): Record<string, number> {
    return Object.fromEntries(this.providerUsage);
  }
}

export function buildStrategy(name: string, limitsJson: string): EmailStrategy {
  switch (name) {
    case STRATEGIES.FAILOVER:
      return new FailoverStrategy();
    case STRATEGIES.ROUNDROBIN:
      return new RoundRobinStrategy();
    case STRATEGIES.PRIORITY: {
      let limits: Record<string, number> = {};
      try {
        limits = JSON.parse(limitsJson) as Record<string, number>;
      } catch {}
      return new PriorityStrategy(limits);
    }
    case STRATEGIES.SINGLE:
    default:
      return new SingleProviderStrategy();
  }
}
