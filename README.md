# mailbuddy

Orkait email service. Cloudflare Worker. Multi-provider (Resend + SendGrid). Transactional + marketing templates.

## Endpoints

All `POST` endpoints require `Authorization: Bearer <MAILBUDDY_API_KEY>`.

| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/v1/health` | GET | no | Liveness + provider list |
| `/v1/templates` | GET | yes | List registered templates |
| `/v1/transactional/send` | POST | yes | Send via transactional template |
| `/v1/marketing/send` | POST | yes | Send via marketing template (bulk) |
| `/v1/raw/send` | POST | yes | Send raw html/text (no template) |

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

# Set secrets (interactive or pipe)
bun run secret:resend       # required
bun run secret:sendgrid     # optional (for failover)
bun run secret:apikeys      # comma-separated consumer keys

bun run deploy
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
