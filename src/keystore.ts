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
  monthly_quota: number | null;
  sent_count: number;
  quota_reset_at: number | null;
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
  monthlyQuota: number | null;
  sentCount: number;
  quotaResetAt: number | null;
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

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
    monthlyQuota: row.monthly_quota,
    sentCount: row.sent_count ?? 0,
    quotaResetAt: row.quota_reset_at,
  };
}

export class KeyStore {
  constructor(private db: D1Database) {}

  async create(params: {
    name: string;
    scopes: string[];
    expiresAt?: number | null;
    createdBy?: string | null;
    monthlyQuota?: number | null;
  }): Promise<CreatedKey> {
    const { raw, prefix } = generateApiKey();
    const hash = await sha256Hex(raw);
    const id = uuid();
    const now = Date.now();
    const quotaResetAt = params.monthlyQuota != null ? now + THIRTY_DAYS_MS : null;

    await this.db
      .prepare(
        `INSERT INTO api_keys (id, key_hash, key_prefix, name, scopes, created_at, expires_at, created_by, monthly_quota, sent_count, quota_reset_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .bind(
        id,
        hash,
        prefix,
        params.name,
        JSON.stringify(params.scopes),
        now,
        params.expiresAt ?? null,
        params.createdBy ?? null,
        params.monthlyQuota ?? null,
        quotaResetAt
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
      monthlyQuota: params.monthlyQuota ?? null,
      sentCount: 0,
      quotaResetAt,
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
    patch: { name?: string; scopes?: string[]; expiresAt?: number | null; monthlyQuota?: number | null }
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
    if (patch.monthlyQuota !== undefined) {
      sets.push("monthly_quota = ?");
      binds.push(patch.monthlyQuota);
      if (patch.monthlyQuota != null && existing.quotaResetAt == null) {
        sets.push("quota_reset_at = ?");
        binds.push(Date.now() + THIRTY_DAYS_MS);
      }
    }

    if (sets.length === 0) return existing;

    binds.push(id);
    await this.db.prepare(`UPDATE api_keys SET ${sets.join(", ")} WHERE id = ?`).bind(...binds).run();
    return this.getById(id);
  }

  /**
   * Check quota and increment counter. Atomic-ish: reads + conditional update.
   * Returns { ok: true } if send allowed (and count incremented), else { ok: false, reason }.
   */
  async consumeQuota(id: string): Promise<{ ok: true; remaining: number | null } | { ok: false; reason: string; resetsAt: number | null }> {
    const row = await this.db
      .prepare(`SELECT monthly_quota, sent_count, quota_reset_at FROM api_keys WHERE id = ?`)
      .bind(id)
      .first<{ monthly_quota: number | null; sent_count: number; quota_reset_at: number | null }>();

    if (!row) return { ok: false, reason: "Key not found", resetsAt: null };

    if (row.monthly_quota == null) {
      return { ok: true, remaining: null };
    }

    const now = Date.now();
    let sentCount = row.sent_count ?? 0;
    let resetAt = row.quota_reset_at;

    if (resetAt != null && now >= resetAt) {
      sentCount = 0;
      resetAt = now + THIRTY_DAYS_MS;
      await this.db
        .prepare(`UPDATE api_keys SET sent_count = 0, quota_reset_at = ? WHERE id = ?`)
        .bind(resetAt, id)
        .run();
    }

    if (sentCount >= row.monthly_quota) {
      return { ok: false, reason: "Monthly quota exceeded", resetsAt: resetAt };
    }

    await this.db
      .prepare(`UPDATE api_keys SET sent_count = sent_count + 1 WHERE id = ?`)
      .bind(id)
      .run();

    return { ok: true, remaining: row.monthly_quota - sentCount - 1 };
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
