import type { EmailTemplate } from "./base";
import { verifyEmailTemplate } from "./transactional/verify-email";
import { passwordResetTemplate } from "./transactional/password-reset";
import { apiKeyRequestTemplate } from "./transactional/api-key-request";
import { apiKeyDeliveryTemplate } from "./transactional/api-key-delivery";
import { welcomeTemplate } from "./marketing/welcome";
import { announcementTemplate } from "./marketing/announcement";
import { newsletterTemplate } from "./marketing/newsletter";
import { primaryAnnouncementTemplate } from "./marketing/primary-announcement";

const all: EmailTemplate[] = [
  verifyEmailTemplate as unknown as EmailTemplate,
  passwordResetTemplate as unknown as EmailTemplate,
  apiKeyRequestTemplate as unknown as EmailTemplate,
  apiKeyDeliveryTemplate as unknown as EmailTemplate,
  welcomeTemplate as unknown as EmailTemplate,
  announcementTemplate as unknown as EmailTemplate,
  newsletterTemplate as unknown as EmailTemplate,
  primaryAnnouncementTemplate as unknown as EmailTemplate,
];

export const TEMPLATE_REGISTRY: Record<string, EmailTemplate> = Object.fromEntries(
  all.map((t) => [t.name, t])
);

export function getTemplate(name: string): EmailTemplate | undefined {
  return TEMPLATE_REGISTRY[name];
}

export function listTemplates(): Array<{ name: string; category: string }> {
  return Object.values(TEMPLATE_REGISTRY).map((t) => ({ name: t.name, category: t.category }));
}
