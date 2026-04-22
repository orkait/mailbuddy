import { sha256Hex, generateApiKey, uuid } from "./utils/crypto";

export interface ApiKeyRecord {
  id: string;
  key_hash: string;
  key_prefix: string;
  name: string;
  scopes: string;
  created_at: number;
  last_used_at: number | null;
  expires_at: number | null;
  revoked_at: number | null;
  created_by: string | null;
}

export interface ApiKeyView {
  id: string;
  keyPrefix: string;
  name: string;
  scopes: string[];
  createdAt: number;
  lastUsedAt: number | null;
  expiresAt: number | null;
  revokedAt: number | null;
  createdBy: string | null;
}

export interface CreatedKey extends ApiKeyView {
  rawKey: string;
}

function toView(row: ApiKeyRecord): ApiKeyView {
  let scopes: string[] = [];
  try {
    scopes = JSON.parse(row.scopes);
  } catch {}
  return {
    id: row.id,
    keyPrefix: row.key_prefix,
    name: row.name,
    scopes,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdBy: row.created_by,
  };
}

export class KeyStore {
  constructor(private db: D1Database) {}

  async create(params: {
    name: string;
    scopes: string[];
    expiresAt?: number | null;
    createdBy?: string | null;
  }): Promise<CreatedKey> {
    const { raw, prefix } = generateApiKey();
    const hash = await sha256Hex(raw);
    const id = uuid();
    const now = Date.now();

    await this.db
      .prepare(
        `INSERT INTO api_keys (id, key_hash, key_prefix, name, scopes, created_at, expires_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        hash,
        prefix,
        params.name,
        JSON.stringify(params.scopes),
        now,
        params.expiresAt ?? null,
        params.createdBy ?? null
      )
      .run();

    return {
      id,
      keyPrefix: prefix,
      name: params.name,
      scopes: params.scopes,
      createdAt: now,
      lastUsedAt: null,
      expiresAt: params.expiresAt ?? null,
      revokedAt: null,
      createdBy: params.createdBy ?? null,
      rawKey: raw,
    };
  }

  async list(): Promise<ApiKeyView[]> {
    const result = await this.db
      .prepare(`SELECT * FROM api_keys ORDER BY created_at DESC`)
      .all<ApiKeyRecord>();
    return result.results.map(toView);
  }

  async getById(id: string): Promise<ApiKeyView | null> {
    const row = await this.db.prepare(`SELECT * FROM api_keys WHERE id = ?`).bind(id).first<ApiKeyRecord>();
    return row ? toView(row) : null;
  }

  async findByRawKey(raw: string): Promise<ApiKeyView | null> {
    const hash = await sha256Hex(raw);
    const row = await this.db
      .prepare(`SELECT * FROM api_keys WHERE key_hash = ?`)
      .bind(hash)
      .first<ApiKeyRecord>();
    return row ? toView(row) : null;
  }

  async update(
    id: string,
    patch: { name?: string; scopes?: string[]; expiresAt?: number | null }
  ): Promise<ApiKeyView | null> {
    const existing = await this.getById(id);
    if (!existing) return null;

    const sets: string[] = [];
    const binds: (string | number | null)[] = [];

    if (patch.name !== undefined) {
      sets.push("name = ?");
      binds.push(patch.name);
    }
    if (patch.scopes !== undefined) {
      sets.push("scopes = ?");
      binds.push(JSON.stringify(patch.scopes));
    }
    if (patch.expiresAt !== undefined) {
      sets.push("expires_at = ?");
      binds.push(patch.expiresAt);
    }

    if (sets.length === 0) return existing;

    binds.push(id);
    await this.db.prepare(`UPDATE api_keys SET ${sets.join(", ")} WHERE id = ?`).bind(...binds).run();
    return this.getById(id);
  }

  async revoke(id: string): Promise<boolean> {
    const now = Date.now();
    const res = await this.db
      .prepare(`UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`)
      .bind(now, id)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  async touchLastUsed(id: string, now: number = Date.now()): Promise<void> {
    await this.db.prepare(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`).bind(now, id).run();
  }
}

export function isActive(key: ApiKeyView, now: number = Date.now()): boolean {
  if (key.revokedAt !== null) return false;
  if (key.expiresAt !== null && key.expiresAt <= now) return false;
  return true;
}
