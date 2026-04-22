import type { Env } from "./env";
import { corsHeaders, parseOrigins, preflight } from "./cors";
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
} from "./routes/admin";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const allowedOrigins = parseOrigins(env.ALLOWED_ORIGINS);
    const headers = corsHeaders(origin, allowedOrigins);

    if (request.method === "OPTIONS") {
      return preflight(headers);
    }

    // Public: health
    if (url.pathname === ROUTES.HEALTH) {
      if (request.method !== "GET") return errorResponse("Method not allowed", 405, headers);
      return handleHealth(request, env, headers);
    }

    // Admin routes
    if (url.pathname === ROUTES.ADMIN_KEYS || url.pathname.startsWith(`${ROUTES.ADMIN_KEYS}/`)) {
      const admin = await authenticateAdmin(request, env);
      if (!admin.ok) return errorResponse(admin.error, admin.status, headers);

      if (url.pathname === ROUTES.ADMIN_KEYS) {
        if (request.method === "POST") return handleAdminCreateKey(request, env, headers);
        if (request.method === "GET") return handleAdminListKeys(request, env, headers);
        return errorResponse("Method not allowed", 405, headers);
      }

      // /v1/admin/keys/:id(/revoke)?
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

    // Caller routes - require scope
    if (url.pathname === ROUTES.TEMPLATES) {
      if (request.method !== "GET") return errorResponse("Method not allowed", 405, headers);
      const auth = await authenticateCaller(request, env, SCOPES.TEMPLATES_READ);
      if (!auth.ok) return errorResponse(auth.error, auth.status, headers);
      return handleListTemplates(request, headers);
    }

    if (url.pathname === ROUTES.RAW_SEND) {
      if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
      const auth = await authenticateCaller(request, env, SCOPES.RAW_SEND);
      if (!auth.ok) return errorResponse(auth.error, auth.status, headers);
      return handleRawSend(request, env, headers);
    }

    if (url.pathname === ROUTES.TRANSACTIONAL_SEND) {
      if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
      const auth = await authenticateCaller(request, env, SCOPES.TRANSACTIONAL_SEND);
      if (!auth.ok) return errorResponse(auth.error, auth.status, headers);
      return handleTransactionalSend(request, env, headers);
    }

    if (url.pathname === ROUTES.MARKETING_SEND) {
      if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
      const auth = await authenticateCaller(request, env, SCOPES.MARKETING_SEND);
      if (!auth.ok) return errorResponse(auth.error, auth.status, headers);
      return handleMarketingSend(request, env, headers);
    }

    return errorResponse("Not found", 404, headers);
  },
};
