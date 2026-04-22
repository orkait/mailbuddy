import type { Env } from "./env";
import { corsHeaders, parseOrigins, preflight } from "./cors";
import { authenticate } from "./auth";
import { errorResponse } from "./utils/response";
import { ROUTES } from "./constants";
import { handleHealth } from "./routes/health";
import { handleListTemplates } from "./routes/templates";
import { handleRawSend } from "./routes/raw";
import { handleTransactionalSend } from "./routes/transactional";
import { handleMarketingSend } from "./routes/marketing";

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

    // All other routes require auth
    const auth = authenticate(request, env);
    if (!auth.ok) {
      return errorResponse(auth.error, auth.status, headers);
    }

    if (url.pathname === ROUTES.TEMPLATES) {
      if (request.method !== "GET") return errorResponse("Method not allowed", 405, headers);
      return handleListTemplates(request, headers);
    }

    if (url.pathname === ROUTES.RAW_SEND) {
      if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
      return handleRawSend(request, env, headers);
    }

    if (url.pathname === ROUTES.TRANSACTIONAL_SEND) {
      if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
      return handleTransactionalSend(request, env, headers);
    }

    if (url.pathname === ROUTES.MARKETING_SEND) {
      if (request.method !== "POST") return errorResponse("Method not allowed", 405, headers);
      return handleMarketingSend(request, env, headers);
    }

    return errorResponse("Not found", 404, headers);
  },
};
