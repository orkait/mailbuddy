import { z } from "zod";
import type { Env } from "../env";
import { EmailService } from "../email-service";
import { buildProviders } from "../providers";
import { buildStrategy } from "../strategies";
import { BaseEmailSchema } from "../types";
import { KeyStore, type ApiKeyView } from "../keystore";
import { errorResponse, jsonResponse } from "../utils/response";
import { VALIDATION_PROVIDER } from "../constants";

const RawSendBodySchema = BaseEmailSchema.partial({ from: true, replyTo: true });

export async function handleRawSend(request: Request, env: Env, headers: Record<string, string>, key: ApiKeyView): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON", 400, headers);
  }

  const parsed = RawSendBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", "), 400, headers);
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

  const result = await service.send(parsed.data);
  if (!result.success) {
    await store.refundQuota(key.id, 1);
    const status = result.provider === VALIDATION_PROVIDER ? 400 : 502;
    return jsonResponse({ ok: false, error: result.error, provider: result.provider }, status, headers);
  }
  return jsonResponse({ ok: true, messageId: result.messageId, provider: result.provider }, 200, headers);
}
