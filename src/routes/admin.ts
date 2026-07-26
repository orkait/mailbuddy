import { z } from "zod";
import type { Env } from "../env";
import { KeyStore } from "../keystore";
import { validateScopes } from "../scopes";
import { AuditLog } from "../audit";
import { errorResponse, jsonResponse, okResponse } from "../utils/response";
import { dbSafe } from "../utils/db-safe";
import { SendLog } from "../sendlog";
import {
  DEFAULT_LIST,
  SEND_STATS_DEFAULT_WINDOW_MS,
  SEND_STATUS,
  UNSUBSCRIBE_LIST_LIMIT,
  UNSUBSCRIBE_SOURCES,
} from "../constants";
import { UnsubscribeStore } from "../unsubscribe";

const CreateKeyBodySchema = z.object({
  name: z.string().min(1).max(120),
  scopes: z.array(z.string()).min(1),
  expiresAt: z.number().int().positive().optional().nullable(),
  createdBy: z.string().max(120).optional().nullable(),
  monthlyQuota: z.number().int().positive().optional().nullable(),
});

const UpdateKeyBodySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  scopes: z.array(z.string()).min(1).optional(),
  expiresAt: z.number().int().positive().nullable().optional(),
  monthlyQuota: z.number().int().positive().nullable().optional(),
});

function auditMeta(request: Request): { ip: string | null; userAgent: string | null } {
  return {
    ip: request.headers.get("CF-Connecting-IP"),
    userAgent: request.headers.get("User-Agent"),
  };
}

export async function handleAdminCreateKey(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON", 400, headers);
  }

  const parsed = CreateKeyBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", "), 400, headers);
  }

  const scopeCheck = validateScopes(parsed.data.scopes);
  if (!scopeCheck.ok) return errorResponse(scopeCheck.error, 400, headers);

  const store = new KeyStore(env.DB);
  const audit = new AuditLog(env.DB);
  const { ip, userAgent } = auditMeta(request);

  const result = await dbSafe(() =>
    store.create({
      name: parsed.data.name,
      scopes: scopeCheck.scopes,
      expiresAt: parsed.data.expiresAt ?? null,
      createdBy: parsed.data.createdBy ?? null,
      monthlyQuota: parsed.data.monthlyQuota ?? null,
    })
  );
  if (!result.ok) return errorResponse(result.error, 503, headers);

  await audit.log({
    action: "key.create",
    targetId: result.data.id,
    ip,
    userAgent,
    meta: { name: result.data.name, scopes: result.data.scopes, monthlyQuota: result.data.monthlyQuota },
  });

  return jsonResponse(
    {
      ok: true,
      message: "Save rawKey now - it will not be shown again",
      key: result.data,
    },
    201,
    headers
  );
}

export async function handleAdminListKeys(_request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  const store = new KeyStore(env.DB);
  const result = await dbSafe(() => store.list());
  if (!result.ok) return errorResponse(result.error, 503, headers);
  return okResponse({ keys: result.data }, headers);
}

export async function handleAdminGetKey(_request: Request, env: Env, id: string, headers: Record<string, string>): Promise<Response> {
  const store = new KeyStore(env.DB);
  const result = await dbSafe(() => store.getById(id));
  if (!result.ok) return errorResponse(result.error, 503, headers);
  if (!result.data) return errorResponse("Not found", 404, headers);
  return okResponse({ key: result.data }, headers);
}

export async function handleAdminUpdateKey(request: Request, env: Env, id: string, headers: Record<string, string>): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON", 400, headers);
  }

  const parsed = UpdateKeyBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", "), 400, headers);
  }

  if (parsed.data.scopes) {
    const scopeCheck = validateScopes(parsed.data.scopes);
    if (!scopeCheck.ok) return errorResponse(scopeCheck.error, 400, headers);
  }

  const store = new KeyStore(env.DB);
  const audit = new AuditLog(env.DB);
  const { ip, userAgent } = auditMeta(request);

  const result = await dbSafe(() => store.update(id, parsed.data));
  if (!result.ok) return errorResponse(result.error, 503, headers);
  if (!result.data) return errorResponse("Not found", 404, headers);

  await audit.log({
    action: "key.update",
    targetId: id,
    ip,
    userAgent,
    meta: parsed.data,
  });

  return okResponse({ key: result.data }, headers);
}

export async function handleAdminRevokeKey(request: Request, env: Env, id: string, headers: Record<string, string>): Promise<Response> {
  const store = new KeyStore(env.DB);
  const audit = new AuditLog(env.DB);
  const { ip, userAgent } = auditMeta(request);

  const result = await dbSafe(() => store.revoke(id));
  if (!result.ok) return errorResponse(result.error, 503, headers);
  if (!result.data) return errorResponse("Not found or already revoked", 404, headers);

  await audit.log({ action: "key.revoke", targetId: id, ip, userAgent });

  return okResponse({ revoked: true, id }, headers);
}

export async function handleAdminListSends(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  const url = new URL(request.url);
  const limitParam = url.searchParams.get("limit");
  const limit = limitParam ? Number(limitParam) : undefined;

  if (limitParam !== null && (!Number.isInteger(limit) || limit! < 1)) {
    return errorResponse("limit must be a positive integer", 400, headers);
  }

  const status = url.searchParams.get("status");
  if (status !== null && status !== SEND_STATUS.SENT && status !== SEND_STATUS.FAILED) {
    return errorResponse(`status must be ${SEND_STATUS.SENT} or ${SEND_STATUS.FAILED}`, 400, headers);
  }

  const log = new SendLog(env.DB);
  const result = await dbSafe(() =>
    log.list({
      limit,
      status: status ?? undefined,
      keyId: url.searchParams.get("keyId") ?? undefined,
      campaignId: url.searchParams.get("campaignId") ?? undefined,
    })
  );
  if (!result.ok) return errorResponse(result.error, 503, headers);
  return okResponse({ sends: result.data }, headers);
}

export async function handleAdminSendStats(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  const url = new URL(request.url);
  const windowParam = url.searchParams.get("windowMs");
  const windowMs = windowParam ? Number(windowParam) : SEND_STATS_DEFAULT_WINDOW_MS;

  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    return errorResponse("windowMs must be a positive number", 400, headers);
  }

  const log = new SendLog(env.DB);
  const result = await dbSafe(() => log.stats(Date.now() - windowMs));
  if (!result.ok) return errorResponse(result.error, 503, headers);
  return okResponse({ windowMs, stats: result.data }, headers);
}

const UnsubscribeBodySchema = z.object({
  email: z.string().email(),
  list: z.string().min(1).optional(),
});

export async function handleAdminListUnsubscribes(_request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  const store = new UnsubscribeStore(env.DB);
  const result = await dbSafe(() => store.list(UNSUBSCRIBE_LIST_LIMIT));
  if (!result.ok) return errorResponse(result.error, 503, headers);
  return okResponse({ unsubscribes: result.data }, headers);
}

export async function handleAdminAddUnsubscribe(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON", 400, headers);
  }

  const parsed = UnsubscribeBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", "), 400, headers);
  }

  const store = new UnsubscribeStore(env.DB);
  const audit = new AuditLog(env.DB);
  const { ip, userAgent } = auditMeta(request);
  const list = parsed.data.list ?? DEFAULT_LIST;

  const result = await dbSafe(() =>
    store.add({ email: parsed.data.email, list, source: UNSUBSCRIBE_SOURCES.ADMIN })
  );
  if (!result.ok) return errorResponse(result.error, 503, headers);

  await audit.log({
    action: "unsubscribe.add",
    targetId: parsed.data.email,
    ip,
    userAgent,
    meta: { list },
  });

  return okResponse({ unsubscribed: true, email: parsed.data.email, list }, headers);
}

export async function handleAdminRemoveUnsubscribe(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  const url = new URL(request.url);
  const email = url.searchParams.get("email");
  if (!email) return errorResponse("Missing email query parameter", 400, headers);

  const list = url.searchParams.get("list") ?? DEFAULT_LIST;
  const store = new UnsubscribeStore(env.DB);
  const audit = new AuditLog(env.DB);
  const { ip, userAgent } = auditMeta(request);

  const result = await dbSafe(() => store.remove(email, list));
  if (!result.ok) return errorResponse(result.error, 503, headers);
  if (!result.data) return errorResponse("Not found", 404, headers);

  await audit.log({ action: "unsubscribe.remove", targetId: email, ip, userAgent, meta: { list } });

  return okResponse({ resubscribed: true, email, list }, headers);
}

export async function handleAdminListAudit(_request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  const audit = new AuditLog(env.DB);
  const result = await dbSafe(() => audit.list(200));
  if (!result.ok) return errorResponse(result.error, 503, headers);
  return okResponse({ entries: result.data }, headers);
}
