import type { BaseEmailProvider } from "../providers";
import type { EmailData, EmailResult } from "../types";
import { EMAIL_ERRORS, PRIORITY_USAGE_WINDOW_MS, STRATEGIES } from "../constants";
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
  private windowStartedAt = Date.now();
  private windowMs: number;

  constructor(limits: Record<string, number> = {}, windowMs: number = PRIORITY_USAGE_WINDOW_MS) {
    this.providerLimits = new Map(Object.entries(limits));
    this.windowMs = windowMs;
  }

  private rollWindow(now: number): void {
    if (now - this.windowStartedAt >= this.windowMs) {
      this.providerUsage.clear();
      this.windowStartedAt = now;
    }
  }

  async send(emailData: EmailData, providers: BaseEmailProvider[]): Promise<EmailResult> {
    if (!isNotEmpty(providers)) return noProviders();
    this.rollWindow(Date.now());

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

/**
 * Cached at module scope so stateful strategies survive across requests within an isolate.
 * Counters are therefore per-isolate, not global: round-robin rotation and priority caps are
 * best-effort, and true global caps would need to live in D1.
 */
const strategyCache = new Map<string, EmailStrategy>();

export function buildStrategy(name: string, limitsJson: string): EmailStrategy {
  const cacheKey = `${name}::${limitsJson}`;
  const cached = strategyCache.get(cacheKey);
  if (cached) return cached;

  const created = createStrategy(name, limitsJson);
  strategyCache.set(cacheKey, created);
  return created;
}

function createStrategy(name: string, limitsJson: string): EmailStrategy {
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
