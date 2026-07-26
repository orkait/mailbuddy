import { z } from "zod";
import type { Env } from "../env";
import { EmailService } from "../email-service";
import { buildProviders } from "../providers";
import { buildStrategy } from "../strategies";
import { getTemplate } from "../templates/registry";
import { KeyStore, type ApiKeyView } from "../keystore";
import { errorResponse, jsonResponse } from "../utils/response";
import { ROUTES, VALIDATION_PROVIDER } from "../constants";
import { SendLog, entryFromResult } from "../sendlog";
import { ensureArray } from "../utils/array";

const TemplateSendBodySchema = z.object({
  template: z.string().min(1),
  to: z.union([z.string().email(), z.array(z.string().email()).min(1)]),
  context: z.record(z.unknown()),
  from: z.string().optional(),
  replyTo: z.string().email().optional(),
  cc: z.union([z.string().email(), z.array(z.string().email())]).optional(),
  bcc: z.union([z.string().email(), z.array(z.string().email())]).optional(),
  subject: z.string().optional(),
  tags: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
});

export async function handleTransactionalSend(
  request: Request,
  env: Env,
  headers: Record<string, string>,
  key: ApiKeyView,
  ctx: ExecutionContext
): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON", 400, headers);
  }

  const parsed = TemplateSendBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", "), 400, headers);
  }

  const template = getTemplate(parsed.data.template);
  if (!template) {
    return errorResponse(`Unknown template: ${parsed.data.template}`, 404, headers);
  }
  if (template.category !== "transactional") {
    return errorResponse(`Template '${template.name}' is not transactional (category=${template.category})`, 400, headers);
  }

  const providers = buildProviders(env);
  if (providers.length === 0) {
    return errorResponse("No providers configured on server", 500, headers);
  }

  const store = new KeyStore(env.DB);
  const quota = await store.consumeQuota(key.id);
  if (!quota.ok) {
    return jsonResponse({ ok: false, error: quota.reason, quotaResetsAt: quota.resetsAt }, 429, headers);
  }

  const service = new EmailService({
    providers,
    strategy: buildStrategy(env.EMAIL_STRATEGY, env.PROVIDER_LIMITS),
    defaultFrom: env.DEFAULT_FROM,
    defaultReplyTo: env.DEFAULT_REPLY_TO,
  });

  const enrichedContext = { company: env.DEFAULT_COMPANY, ...parsed.data.context };

  const result = await service.sendWithTemplate(template, enrichedContext, {
    to: parsed.data.to,
    from: parsed.data.from,
    replyTo: parsed.data.replyTo,
    cc: parsed.data.cc,
    bcc: parsed.data.bcc,
    subject: parsed.data.subject,
    tags: parsed.data.tags,
  });

  const sendLog = new SendLog(env.DB);
  ctx.waitUntil(
    sendLog.record(
      ensureArray(parsed.data.to).map((recipient) =>
        entryFromResult(result, {
          keyId: key.id,
          route: ROUTES.TRANSACTIONAL_SEND,
          template: template.name,
          recipient,
        })
      )
    )
  );

  if (!result.success) {
    await store.refundQuota(key.id, 1);
    const status = result.provider === VALIDATION_PROVIDER ? 400 : 502;
    return jsonResponse({ ok: false, error: result.error, provider: result.provider }, status, headers);
  }
  return jsonResponse({ ok: true, template: template.name, messageId: result.messageId, provider: result.provider }, 200, headers);
}
