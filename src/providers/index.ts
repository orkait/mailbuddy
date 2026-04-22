import type { Env } from "../env";
import { BaseEmailProvider } from "./base";
import { ResendProvider } from "./resend";
import { SendGridProvider } from "./sendgrid";
import { BrevoProvider } from "./brevo";
import { EMAIL_PROVIDERS } from "../constants";

export { BaseEmailProvider, type EmailProviderConfig } from "./base";
export { ResendProvider, type ResendConfig } from "./resend";
export { SendGridProvider, type SendGridConfig } from "./sendgrid";
export { BrevoProvider, type BrevoConfig } from "./brevo";

export function buildProviders(env: Env): BaseEmailProvider[] {
  const enabled = env.ENABLED_PROVIDERS.split(",").map((s) => s.trim()).filter(Boolean);
  const providers: BaseEmailProvider[] = [];

  for (const name of enabled) {
    if (name === EMAIL_PROVIDERS.RESEND) {
      if (!env.RESEND_API_KEY) continue;
      providers.push(new ResendProvider({ apiKey: env.RESEND_API_KEY }));
    } else if (name === EMAIL_PROVIDERS.SENDGRID) {
      if (!env.SENDGRID_API_KEY) continue;
      providers.push(new SendGridProvider({ apiKey: env.SENDGRID_API_KEY }));
    } else if (name === EMAIL_PROVIDERS.BREVO) {
      if (!env.BREVO_API_KEY) continue;
      providers.push(new BrevoProvider({ apiKey: env.BREVO_API_KEY }));
    }
  }

  return providers;
}
