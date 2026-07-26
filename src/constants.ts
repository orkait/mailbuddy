export const EMAIL_PROVIDERS = {
  RESEND: "resend",
  SENDGRID: "sendgrid",
  BREVO: "brevo",
} as const;

export const DEFAULT_API_URLS = {
  RESEND: "https://api.resend.com",
  SENDGRID: "https://api.sendgrid.com",
  BREVO: "https://api.brevo.com",
} as const;

export const EMAIL_ERRORS = {
  NO_PROVIDERS: "No email providers configured",
  ALL_PROVIDERS_FAILED: "All providers failed",
  ALL_PROVIDERS_EXHAUSTED: "All providers exhausted or failed",
  INVALID_CONFIG: "Invalid configuration",
  PROVIDER_REQUIRED: "At least one provider is required",
} as const;

export const DEFAULT_EXPIRY_HOURS = {
  EMAIL_VERIFICATION: 24,
  PASSWORD_RESET: 1,
  API_KEY_REQUEST: 72,
} as const;

export const STRATEGIES = {
  SINGLE: "single",
  FAILOVER: "failover",
  ROUNDROBIN: "roundrobin",
  PRIORITY: "priority",
} as const;

export const ROUTES = {
  HEALTH: "/v1/health",
  TEMPLATES: "/v1/templates",
  TRANSACTIONAL_SEND: "/v1/transactional/send",
  MARKETING_SEND: "/v1/marketing/send",
  RAW_SEND: "/v1/raw/send",
  ADMIN_KEYS: "/v1/admin/keys",
  ADMIN_AUDIT: "/v1/admin/audit",
  ADMIN_SENDS: "/v1/admin/sends",
  ADMIN_SEND_STATS: "/v1/admin/sends/stats",
  ADMIN_UNSUBSCRIBES: "/v1/admin/unsubscribes",
  UNSUBSCRIBE: "/v1/unsubscribe",
} as const;

export const DEFAULT_LIST = "marketing";

export const UNSUBSCRIBE_SOURCES = {
  ONE_CLICK: "one-click",
  LINK: "link",
  ADMIN: "admin",
} as const;

export const UNSUBSCRIBE_LIST_LIMIT = 500;

export const LIST_UNSUBSCRIBE_POST_VALUE = "List-Unsubscribe=One-Click";

export const SEND_STATUS = {
  SENT: "sent",
  FAILED: "failed",
} as const;

export const SEND_LOG_ERROR_MAX_LENGTH = 500;

export const SEND_LOG_LIST_LIMIT = 200;

export const SEND_STATS_DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1000;

export const VALIDATION_PROVIDER = "validation";

export const QUOTA_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export const PRIORITY_USAGE_WINDOW_MS = QUOTA_WINDOW_MS;

export const MARKETING_SEND_BATCH_SIZE = 10;

export const CATEGORIES = {
  TRANSACTIONAL: "transactional",
  MARKETING: "marketing",
} as const;
