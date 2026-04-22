import { z } from "zod";
import type { Env } from "../env";
import { EmailService } from "../email-service";
import { buildProviders } from "../providers";
import { buildStrategy } from "../strategies";
import { getTemplate } from "../templates/registry";
import { KeyStore, type ApiKeyView } from "../keystore";
import { errorResponse, jsonResponse } from "../utils/response";

const MarketingSendBodySchema = z.object({
  template: z.string().min(1),
  recipients: z.array(z.string().email()).min(1).max(100),
  context: z.record(z.unknown()),
  campaignId: z.string().optional(),
  from: z.string().optional(),
  replyTo: z.string().email().optional(),
  subject: z.string().optional(),
});

export async function handleMarketingSend(request: Request, env: Env, headers: Record<string, string>, key: ApiKeyView): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON", 400, headers);
  }

  const parsed = MarketingSendBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", "), 400, headers);
  }

  const template = getTemplate(parsed.data.template);
  if (!template) {
    return errorResponse(`Unknown template: ${parsed.data.template}`, 404, headers);
  }
  if (template.category !== "marketing") {
    return errorResponse(`Template '${template.name}' is not marketing (category=${template.category})`, 400, headers);
  }

  const providers = buildProviders(env);
  if (providers.length === 0) {
    return errorResponse("No providers configured on server", 500, headers);
  }

  const store = new KeyStore(env.DB);
  for (let i = 0; i < parsed.data.recipients.length; i++) {
    const quota = await store.consumeQuota(key.id);
    if (!quota.ok) {
      return jsonResponse(
        {
          ok: false,
          error: quota.reason,
          reservedBeforeFailure: i,
          totalRequested: parsed.data.recipients.length,
          quotaResetsAt: quota.resetsAt,
        },
        429,
        headers
      );
    }
  }

  const service = new EmailService({
    providers,
    strategy: buildStrategy(env.EMAIL_STRATEGY, env.PROVIDER_LIMITS),
    defaultFrom: env.DEFAULT_FROM,
    defaultReplyTo: env.DEFAULT_REPLY_TO,
  });

  const enrichedContext = { company: env.DEFAULT_COMPANY, ...parsed.data.context };
  const tags = parsed.data.campaignId
    ? [{ name: "campaign", value: parsed.data.campaignId }, { name: "category", value: "marketing" }]
    : [{ name: "category", value: "marketing" }];

  const results = await Promise.all(
    parsed.data.recipients.map((recipient) =>
      service.sendWithTemplate(template, enrichedContext, {
        to: recipient,
        from: parsed.data.from,
        replyTo: parsed.data.replyTo,
        subject: parsed.data.subject,
        tags,
      })
    )
  );

  const sent = results.filter((r) => r.success).length;
  const failed = results.length - sent;
  const anySuccess = sent > 0;

  return jsonResponse(
    {
      ok: anySuccess,
      template: template.name,
      campaignId: parsed.data.campaignId,
      sent,
      failed,
      results: results.map((r, i) => ({
        recipient: parsed.data.recipients[i],
        success: r.success,
        messageId: r.messageId,
        error: r.error,
        provider: r.provider,
      })),
    },
    anySuccess ? 200 : 502,
    headers
  );
}
