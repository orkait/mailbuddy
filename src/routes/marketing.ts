import { z } from "zod";
import type { Env } from "../env";
import { EmailService } from "../email-service";
import { buildProviders } from "../providers";
import { buildStrategy } from "../strategies";
import { getTemplate } from "../templates/registry";
import { KeyStore, type ApiKeyView } from "../keystore";
import { errorResponse, jsonResponse } from "../utils/response";
import {
  DEFAULT_LIST,
  LIST_UNSUBSCRIBE_POST_VALUE,
  MARKETING_SEND_BATCH_SIZE,
  ROUTES,
} from "../constants";
import type { EmailResult } from "../types";
import { SendLog, entryFromResult } from "../sendlog";
import { UnsubscribeStore, signUnsubscribeToken, unsubscribeUrl } from "../unsubscribe";

const RecipientSchema = z.union([
  z.string().email(),
  z.object({
    email: z.string().email(),
    context: z.record(z.unknown()).optional(),
  }),
]);

const MarketingSendBodySchema = z.object({
  template: z.string().min(1),
  recipients: z.array(RecipientSchema).min(1).max(100),
  context: z.record(z.unknown()),
  campaignId: z.string().optional(),
  list: z.string().min(1).optional(),
  from: z.string().optional(),
  replyTo: z.string().email().optional(),
  subject: z.string().optional(),
});

interface Recipient {
  email: string;
  context: Record<string, unknown>;
}

function normalizeRecipients(input: z.infer<typeof RecipientSchema>[]): Recipient[] {
  return input.map((entry) =>
    typeof entry === "string"
      ? { email: entry, context: {} }
      : { email: entry.email, context: entry.context ?? {} }
  );
}

export async function handleMarketingSend(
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

  const parsed = MarketingSendBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", "), 400, headers);
  }

  const data = parsed.data;

  const template = getTemplate(data.template);
  if (!template) {
    return errorResponse(`Unknown template: ${data.template}`, 404, headers);
  }
  if (template.category !== "marketing") {
    return errorResponse(`Template '${template.name}' is not marketing (category=${template.category})`, 400, headers);
  }

  // Bulk mail without a working opt-out path is the failure this route exists to prevent.
  if (!env.UNSUBSCRIBE_SECRET) {
    return errorResponse("Server misconfigured: UNSUBSCRIBE_SECRET missing", 500, headers);
  }

  const providers = buildProviders(env);
  if (providers.length === 0) {
    return errorResponse("No providers configured on server", 500, headers);
  }

  const list = data.list ?? DEFAULT_LIST;
  const requested = normalizeRecipients(data.recipients);

  const suppressionStore = new UnsubscribeStore(env.DB);
  const { suppressed } = await suppressionStore.partition(
    requested.map((r) => r.email),
    list
  );
  const suppressedSet = new Set(suppressed);
  const recipients = requested.filter((r) => !suppressedSet.has(r.email));

  if (recipients.length === 0) {
    return jsonResponse(
      {
        ok: false,
        error: "Every recipient has unsubscribed from this list",
        list,
        suppressed: suppressed.length,
        sent: 0,
        failed: 0,
      },
      200,
      headers
    );
  }

  const store = new KeyStore(env.DB);
  const quota = await store.consumeQuota(key.id, recipients.length);
  if (!quota.ok) {
    return jsonResponse(
      {
        ok: false,
        error: quota.reason,
        totalRequested: recipients.length,
        quotaResetsAt: quota.resetsAt,
      },
      429,
      headers
    );
  }

  const service = new EmailService({
    providers,
    strategy: buildStrategy(env.EMAIL_STRATEGY, env.PROVIDER_LIMITS),
    defaultFrom: env.DEFAULT_FROM,
    defaultReplyTo: env.DEFAULT_REPLY_TO,
  });

  const sharedContext = { company: env.DEFAULT_COMPANY, ...data.context };
  const tags = data.campaignId
    ? [{ name: "campaign", value: data.campaignId }, { name: "category", value: "marketing" }]
    : [{ name: "category", value: "marketing" }];

  async function sendTo(recipient: Recipient): Promise<EmailResult> {
    const token = await signUnsubscribeToken(env.UNSUBSCRIBE_SECRET!, {
      email: recipient.email,
      list,
    });
    const optOutUrl = unsubscribeUrl(env.PUBLIC_BASE_URL, ROUTES.UNSUBSCRIBE, token);

    return service.sendWithTemplate(
      template!,
      { ...sharedContext, ...recipient.context, unsubscribeUrl: optOutUrl },
      {
        to: recipient.email,
        from: data.from,
        replyTo: data.replyTo,
        subject: data.subject,
        tags,
        headers: {
          "List-Unsubscribe": `<${optOutUrl}>`,
          "List-Unsubscribe-Post": LIST_UNSUBSCRIBE_POST_VALUE,
        },
      }
    );
  }

  const results: EmailResult[] = [];
  for (let i = 0; i < recipients.length; i += MARKETING_SEND_BATCH_SIZE) {
    const batch = recipients.slice(i, i + MARKETING_SEND_BATCH_SIZE);
    results.push(...(await Promise.all(batch.map(sendTo))));
  }

  const sent = results.filter((r) => r.success).length;
  const failed = results.length - sent;
  const anySuccess = sent > 0;

  if (failed > 0) {
    await store.refundQuota(key.id, failed);
  }

  const sendLog = new SendLog(env.DB);
  ctx.waitUntil(
    sendLog.record(
      results.map((result, i) =>
        entryFromResult(result, {
          keyId: key.id,
          route: ROUTES.MARKETING_SEND,
          template: template.name,
          recipient: recipients[i]!.email,
          campaignId: data.campaignId ?? null,
        })
      )
    )
  );

  return jsonResponse(
    {
      ok: anySuccess,
      template: template.name,
      campaignId: data.campaignId,
      list,
      sent,
      failed,
      suppressed: suppressed.length,
      suppressedRecipients: suppressed,
      results: results.map((r, i) => ({
        recipient: recipients[i]!.email,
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
