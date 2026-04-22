export interface Env {
  RESEND_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  MAILBUDDY_API_KEYS?: string;
  ADMIN_TOKEN: string;

  EMAIL_STRATEGY: string;
  ENABLED_PROVIDERS: string;

  DEFAULT_FROM: string;
  DEFAULT_REPLY_TO: string;
  DEFAULT_COMPANY: string;

  ALLOWED_ORIGINS: string;
  PROVIDER_LIMITS: string;

  DB: D1Database;
}
