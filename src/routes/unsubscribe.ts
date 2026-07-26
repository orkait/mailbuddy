import type { Env } from "../env";
import { UNSUBSCRIBE_SOURCES } from "../constants";
import { UnsubscribeStore, verifyUnsubscribeToken } from "../unsubscribe";
import { errorResponse, okResponse } from "../utils/response";
import { escapeHtml } from "../utils/html";

function page(title: string, message: string, status: number): Response {
  return new Response(
    `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <div style="max-width:520px;margin:80px auto;padding:40px;background-color:#ffffff;border:1px solid #eeeeee;border-radius:10px;">
    <h1 style="margin:0 0 16px 0;font-size:20px;font-weight:700;color:#1a1a1a;">${escapeHtml(title)}</h1>
    <p style="margin:0;font-size:15px;line-height:1.65;color:#333333;">${escapeHtml(message)}</p>
  </div>
</body>
</html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

/**
 * Public, unauthenticated: mail clients and provider servers call this directly.
 * POST is the RFC 8058 one-click path; GET is the in-body link.
 */
export async function handleUnsubscribe(
  request: Request,
  env: Env,
  headers: Record<string, string>
): Promise<Response> {
  const wantsJson = request.method === "POST";

  if (!env.UNSUBSCRIBE_SECRET) {
    return wantsJson
      ? errorResponse("Server misconfigured: UNSUBSCRIBE_SECRET missing", 500, headers)
      : page("Something went wrong", "This unsubscribe link cannot be processed right now.", 500);
  }

  const token = new URL(request.url).searchParams.get("token");
  if (!token) {
    return wantsJson
      ? errorResponse("Missing token", 400, headers)
      : page("Invalid link", "This unsubscribe link is missing its token.", 400);
  }

  const claim = await verifyUnsubscribeToken(env.UNSUBSCRIBE_SECRET, token);
  if (!claim) {
    return wantsJson
      ? errorResponse("Invalid token", 400, headers)
      : page("Invalid link", "This unsubscribe link is invalid or has been altered.", 400);
  }

  const store = new UnsubscribeStore(env.DB);
  await store.add({
    email: claim.email,
    list: claim.list,
    source: request.method === "POST" ? UNSUBSCRIBE_SOURCES.ONE_CLICK : UNSUBSCRIBE_SOURCES.LINK,
  });

  return wantsJson
    ? okResponse({ unsubscribed: true, email: claim.email, list: claim.list }, headers)
    : page(
        "You have been unsubscribed",
        `${claim.email} will no longer receive ${claim.list} email from us.`,
        200
      );
}
