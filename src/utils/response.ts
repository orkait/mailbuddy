export function jsonResponse(body: unknown, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

export function errorResponse(error: string, status: number, extraHeaders: Record<string, string> = {}): Response {
  return jsonResponse({ ok: false, error }, status, extraHeaders);
}

export function okResponse(body: Record<string, unknown>, extraHeaders: Record<string, string> = {}): Response {
  return jsonResponse({ ok: true, ...body }, 200, extraHeaders);
}
