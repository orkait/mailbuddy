import type { Env } from "./env";
import { corsHeaders, isOriginForbidden, parseOrigins, preflight } from "./cors";
import { authenticateAdmin, authenticateCaller } from "./auth";
import { errorResponse } from "./utils/response";
import { ROUTES } from "./constants";
import { SCOPES } from "./scopes";
import { handleHealth } from "./routes/health";
import { handleListTemplates } from "./routes/templates";
import { handleRawSend } from "./routes/raw";
import { handleTransactionalSend } from "./routes/transactional";
import { handleMarketingSend } from "./routes/marketing";
import {
  handleAdminCreateKey,
  handleAdminListKeys,
  handleAdminGetKey,
  handleAdminUpdateKey,
  handleAdminRevokeKey,
  handleAdminListAudit,
  handleAdminListSends,
  handleAdminSendStats,
  handleAdminListUnsubscribes,
  handleAdminAddUnsubscribe,
  handleAdminRemoveUnsubscribe,
} from "./routes/admin";
import { handleUnsubscribe } from "./routes/unsubscribe";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = request.headers.get("Origin");
    const allowedOrigins = parseOrigins(env.ALLOWED_ORIGINS);
    const headers = corsHeaders(origin, allowedOrigins);

    // Strict CORS: if browser is calling from non-allowed origin, block outright
    if (isOriginForbidden(origin, allowedOrigins)) {
      return errorResponse("Origin not allowed", 403, {});
    }

    try {
      return await route(request, env, ctx, headers);
    } catch (err) {
      console.error("unhandled request error:", err);
      return errorResponse("Internal error", 500, headers);
    }
  },
};

async function route(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  headers: Record<string, string>
): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    return preflight(headers);
  }

  if (url.pathname === ROUTES.HEALTH) {
    if (request.method !== "GET") return errorResponse("Method not allowed", 405, headers);
    return handleHealth(request, env, headers);
  }

  // Public: mail clients and provider servers call this with no credentials.
  if (url.pathname === ROUTES.UNSUBSCRIBE) {
    if (request.method !== "GET" && request.method !== "POST") {
      return errorResponse("Method not allowed", 405, headers);
    }
    return handleUnsubscribe(request, env, headers);
  }

  if (url.pathname === ROUTES.ADMIN_UNSUBSCRIBES) {
    const admin = await authenticateAdmin(request, env, ctx);
    if (!admin.ok) return errorResponse(admin.error, admin.status, headers);

    if (request.method === "GET") return handleAdminListUnsubscribes(request, env, headers);
    if (request.method === "POST") return handleAdminAddUnsubscribe(request, env, headers);
    if (request.method === "DELETE") return handleAdminRemoveUnsubscribe(request, env, headers);
    return errorResponse("Method not allowed", 405, headers);
  }

  if (
    url.pathname === ROUTES.ADMIN_AUDIT ||
    url.pathname === ROUTES.ADMIN_SENDS ||
    url.pathname === ROUTES.ADMIN_SEND_STATS
  ) {
    const admin = await authenticateAdmin(request, env, ctx);
    if (!admin.ok) return errorResponse(admin.error, admin.status, headers);
    if (request.method !== "GET") return errorResponse("Method not allowed", 405, headers);

    if (url.pathname === ROUTES.ADMIN_AUDIT) return handleAdminListAudit(request, env, headers);
    if (url.pathname === ROUTES.ADMIN_SEND_STATS) return handleAdminSendStats(request, env, headers);
    return handleAdminListSends(request, env, headers);
  }

  if (url.pathname === ROUTES.ADMIN_KEYS || url.pathname.startsWith(`${ROUTES.ADMIN_KEYS}/`)) {
    const admin = await authenticateAdmin(request, env, ctx);
    if (!admin.ok) return errorResponse(admin.error, admin.status, headers);

    if (url.pathname === ROUTES.ADMIN_KEYS) {
      if (request.method === "POST") return handleAdminCreateKey(request, env, headers);
      if (request.method === "GET") return handleAdminListKeys(request, env, headers);
      return errorResponse("Method not allowed", 405, headers);
    }

    const parts = url.pathname.slice(ROUTES.ADMIN_KEYS.length + 1).split("/");
    const id = parts[0] ?? "";
    const sub = parts[1];

    if (!id) return errorResponse("Missing key id", 400, headers);

    if (sub === "revoke") {
      if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
      return handleAdminRevokeKey(request, env, id, headers);
    }

    if (sub) return errorResponse("Not found", 404, headers);

    if (request.method === "GET") return handleAdminGetKey(request, env, id, headers);
    if (request.method === "PATCH") return handleAdminUpdateKey(request, env, id, headers);
    return errorResponse("Method not allowed", 405, headers);
  }

  if (url.pathname === ROUTES.TEMPLATES) {
    if (request.method !== "GET") return errorResponse("Method not allowed", 405, headers);
    const auth = await authenticateCaller(request, env, SCOPES.TEMPLATES_READ, ctx);
    if (!auth.ok) return errorResponse(auth.error, auth.status, headers);
    return handleListTemplates(request, headers);
  }

  if (url.pathname === ROUTES.RAW_SEND) {
    if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
    const auth = await authenticateCaller(request, env, SCOPES.RAW_SEND, ctx);
    if (!auth.ok) return errorResponse(auth.error, auth.status, headers);
    return handleRawSend(request, env, headers, auth.key, ctx);
  }

  if (url.pathname === ROUTES.TRANSACTIONAL_SEND) {
    if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
    const auth = await authenticateCaller(request, env, SCOPES.TRANSACTIONAL_SEND, ctx);
    if (!auth.ok) return errorResponse(auth.error, auth.status, headers);
    return handleTransactionalSend(request, env, headers, auth.key, ctx);
  }

  if (url.pathname === ROUTES.MARKETING_SEND) {
    if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
    const auth = await authenticateCaller(request, env, SCOPES.MARKETING_SEND, ctx);
    if (!auth.ok) return errorResponse(auth.error, auth.status, headers);
    return handleMarketingSend(request, env, headers, auth.key, ctx);
  }

  return errorResponse("Not found", 404, headers);
}
