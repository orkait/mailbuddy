import type { Env } from "../env";
import { buildProviders } from "../providers";
import { okResponse } from "../utils/response";

export async function handleHealth(_request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  const providers = buildProviders(env);
  return okResponse(
    {
      status: "healthy",
      providers: providers.map((p) => p.getName()),
      strategy: env.EMAIL_STRATEGY,
      ts: new Date().toISOString(),
    },
    headers
  );
}
