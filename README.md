# mailbuddy

Orkait email service. Cloudflare Worker. Multi-provider (Resend + SendGrid). Transactional + marketing templates.

## Endpoints

All endpoints except `/v1/health` require `Authorization: Bearer <TOKEN>`.

### Public / Caller (`Bearer <API_KEY>`)
| Route | Method | Scope required | Purpose |
|---|---|---|---|
| `/v1/health` | GET | - | Liveness + provider list |
| `/v1/templates` | GET | `templates:read` | List registered templates |
| `/v1/transactional/send` | POST | `transactional:send` | Send via transactional template |
| `/v1/marketing/send` | POST | `marketing:send` | Send via marketing template (bulk) |
| `/v1/raw/send` | POST | `raw:send` | Send raw html/text (no template) |

### Admin (`Bearer <ADMIN_TOKEN>`)
| Route | Method | Purpose |
|---|---|---|
| `/v1/admin/keys` | POST | Create new API key - returns `rawKey` ONCE |
| `/v1/admin/keys` | GET | List all keys (no plaintext, just prefixes) |
| `/v1/admin/keys/:id` | GET | Key metadata |
| `/v1/admin/keys/:id` | PATCH | Update name / scopes / expiresAt |
| `/v1/admin/keys/:id/revoke` | POST | Soft-revoke |

### Scopes

| Scope | Grants |
|---|---|
| `transactional:send` | `/v1/transactional/send` |
| `marketing:send` | `/v1/marketing/send` |
| `raw:send` | `/v1/raw/send` |
| `templates:read` | `/v1/templates` |
| `*` | all of the above (wildcard) |

Scopes stored as JSON array per key. Each route enforces its scope via middleware.

## Templates

### Transactional
- `verify-email` - email verification link
- `password-reset` - password reset link
- `api-key-request` - admin notification for new API key request
- `api-key-delivery` - deliver API key to approved requester

### Marketing
- `welcome` - post-signup welcome
- `announcement` - product/launch updates
- `newsletter` - periodic digest

## Setup

```bash
bun install

# D1 database (first time only)
wrangler d1 create mailbuddy-keys
# copy the database_id into wrangler.toml
wrangler d1 execute mailbuddy-keys --remote --file=migrations/0001_init.sql

# Secrets
bun run secret:resend       # required
bun run secret:sendgrid     # optional (for failover)
wrangler secret put ADMIN_TOKEN    # required - for /v1/admin/* routes
# MAILBUDDY_API_KEYS is an optional env fallback; prefer creating keys via /v1/admin/keys

bun run deploy
```

## Managing keys

```bash
# Create a key
curl -X POST https://mailbuddy.<account>.workers.dev/v1/admin/keys \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"rustbox-landing","scopes":["transactional:send"]}'
# Response includes rawKey - save it, it is never shown again

# List keys
curl https://mailbuddy.<account>.workers.dev/v1/admin/keys \
  -H "Authorization: Bearer $ADMIN_TOKEN"

# Revoke a key
curl -X POST https://mailbuddy.<account>.workers.dev/v1/admin/keys/<id>/revoke \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

## Environment (wrangler.toml `[vars]`)

| Var | Default | Purpose |
|---|---|---|
| `EMAIL_STRATEGY` | `single` | `single` \| `failover` \| `roundrobin` \| `priority` |
| `ENABLED_PROVIDERS` | `resend` | comma list: `resend`, `sendgrid` |
| `DEFAULT_FROM` | `Orkait <connect@tx.orkait.com>` | fallback sender |
| `DEFAULT_REPLY_TO` | `connect@orkait.com` | fallback reply-to |
| `DEFAULT_COMPANY` | `Orkait` | injected into template context if not provided |
| `ALLOWED_ORIGINS` | rustbox domains | CORS allowlist, comma-separated |
| `PROVIDER_LIMITS` | `{}` | JSON caps per provider for priority strategy |

## Example calls

### Transactional - verify email

```bash
curl -X POST https://mailbuddy.<account>.workers.dev/v1/transactional/send \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "template": "verify-email",
    "to": "jane@acme.com",
    "context": {
      "userName": "Jane",
      "verificationUrl": "https://app.example.com/verify?token=abc"
    }
  }'
```

### Transactional - API key request (admin notification)

```bash
curl -X POST https://mailbuddy.<account>.workers.dev/v1/transactional/send \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "template": "api-key-request",
    "to": "admin@orkait.com",
    "replyTo": "connect@orkait.com",
    "context": {
      "requesterName": "Jane Smith",
      "requesterEmail": "jane@acme.com",
      "requesterCompany": "Acme Inc",
      "useCase": "online-judge",
      "product": "Rustbox"
    }
  }'
```

### Marketing - announcement blast

```bash
curl -X POST https://mailbuddy.<account>.workers.dev/v1/marketing/send \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "template": "announcement",
    "recipients": ["alice@x.com","bob@y.com"],
    "campaignId": "2026-04-beta-launch",
    "context": {
      "headline": "Rustbox Beta is live",
      "subheadline": "Cloud runtime for untrusted code",
      "bodyText": "Eight languages, 36ms median latency, evidence-backed verdicts.",
      "ctaLabel": "Open playground",
      "ctaUrl": "https://rustbox.orkait.com/playground"
    }
  }'
```

### Raw passthrough

```bash
curl -X POST https://mailbuddy.<account>.workers.dev/v1/raw/send \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "someone@example.com",
    "subject": "Hi",
    "html": "<h1>Hello</h1>",
    "text": "Hello"
  }'
```

## Adding templates

1. Add zod schema + `createTemplate` in `src/templates/{transactional,marketing}/<name>.ts`
2. Import + register in `src/templates/registry.ts`
3. Redeploy

Layout helpers (`wrapLayout`, `ctaButton`, `paragraph`, `linkFallback`) in `src/templates/layout.ts` give consistent dark-mode-aware email shells.

## Adding providers

1. Extend `BaseEmailProvider` in `src/providers/<name>.ts`
2. Register in `src/providers/index.ts` `buildProviders()`
3. Add API key to `wrangler.toml` env + secret config
