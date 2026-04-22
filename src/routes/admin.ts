import { z } from "zod";
import type { Env } from "../env";
import { KeyStore } from "../keystore";
import { validateScopes } from "../scopes";
import { errorResponse, jsonResponse, okResponse } from "../utils/response";

const CreateKeyBodySchema = z.object({
  name: z.string().min(1).max(120),
  scopes: z.array(z.string()).min(1),
  expiresAt: z.number().int().positive().optional().nullable(),
  createdBy: z.string().optional().nullable(),
});

const UpdateKeyBodySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  scopes: z.array(z.string()).min(1).optional(),
  expiresAt: z.number().int().positive().nullable().optional(),
});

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
  const created = await store.create({
    name: parsed.data.name,
    scopes: scopeCheck.scopes,
    expiresAt: parsed.data.expiresAt ?? null,
    createdBy: parsed.data.createdBy ?? null,
  });

  return jsonResponse(
    {
      ok: true,
      message: "Save rawKey now - it will not be shown again",
      key: created,
    },
    201,
    headers
  );
}

export async function handleAdminListKeys(_request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
  const store = new KeyStore(env.DB);
  const keys = await store.list();
  return okResponse({ keys }, headers);
}

export async function handleAdminGetKey(_request: Request, env: Env, id: string, headers: Record<string, string>): Promise<Response> {
  const store = new KeyStore(env.DB);
  const key = await store.getById(id);
  if (!key) return errorResponse("Not found", 404, headers);
  return okResponse({ key }, headers);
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
  const updated = await store.update(id, parsed.data);
  if (!updated) return errorResponse("Not found", 404, headers);
  return okResponse({ key: updated }, headers);
}

export async function handleAdminRevokeKey(_request: Request, env: Env, id: string, headers: Record<string, string>): Promise<Response> {
  const store = new KeyStore(env.DB);
  const revoked = await store.revoke(id);
  if (!revoked) return errorResponse("Not found or already revoked", 404, headers);
  return okResponse({ revoked: true, id }, headers);
}
