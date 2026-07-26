export interface Env {
  RESEND_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  BREVO_API_KEY?: string;
  ADMIN_TOKEN: string;

  EMAIL_STRATEGY: string;
  ENABLED_PROVIDERS: string;

  DEFAULT_FROM: string;
  DEFAULT_REPLY_TO: string;
  DEFAULT_COMPANY: string;

  ALLOWED_ORIGINS: string;
  PROVIDER_LIMITS: string;

  PUBLIC_BASE_URL: string;
  UNSUBSCRIBE_SECRET?: string;

  DB: D1Database;
}
