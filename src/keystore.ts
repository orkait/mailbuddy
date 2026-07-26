import { sha256Hex, generateApiKey, uuid } from "./utils/crypto";
import { parseScopes } from "./scopes";
import { QUOTA_WINDOW_MS } from "./constants";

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

export interface CreatedKey extends ApiKeyView {
  rawKey: string;
}

export type QuotaResult =
  | { ok: true; remaining: number | null }
  | { ok: false; reason: string; resetsAt: number | null };

function toView(row: ApiKeyRecord): ApiKeyView {
  return {
    id: row.id,
    keyPrefix: row.key_prefix,
    name: row.name,
    scopes: parseScopes(row.scopes),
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
    const quotaResetAt = params.monthlyQuota != null ? now + QUOTA_WINDOW_MS : null;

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
        binds.push(Date.now() + QUOTA_WINDOW_MS);
      }
    }

    if (sets.length === 0) return existing;

    binds.push(id);
    await this.db.prepare(`UPDATE api_keys SET ${sets.join(", ")} WHERE id = ?`).bind(...binds).run();
    return this.getById(id);
  }

  /**
   * Reserve `units` sends against the key's quota. The window roll, the limit check and the
   * increment happen in one conditional UPDATE, so concurrent requests cannot both observe
   * the same pre-increment sent_count and overshoot the quota.
   */
  async consumeQuota(id: string, units = 1): Promise<QuotaResult> {
    if (units < 1) return { ok: true, remaining: null };

    const now = Date.now();
    const nextReset = now + QUOTA_WINDOW_MS;

    const res = await this.db
      .prepare(
        `UPDATE api_keys
            SET sent_count = CASE WHEN quota_reset_at IS NOT NULL AND ? >= quota_reset_at THEN ? ELSE sent_count + ? END,
                quota_reset_at = CASE WHEN quota_reset_at IS NOT NULL AND ? >= quota_reset_at THEN ? ELSE quota_reset_at END
          WHERE id = ?
            AND (
              monthly_quota IS NULL
              OR (quota_reset_at IS NOT NULL AND ? >= quota_reset_at AND ? <= monthly_quota)
              OR sent_count + ? <= monthly_quota
            )`
      )
      .bind(now, units, units, now, nextReset, id, now, units, units)
      .run();

    if ((res.meta?.changes ?? 0) > 0) {
      const row = await this.db
        .prepare(`SELECT monthly_quota, sent_count FROM api_keys WHERE id = ?`)
        .bind(id)
        .first<{ monthly_quota: number | null; sent_count: number }>();
      const remaining =
        row?.monthly_quota == null ? null : Math.max(0, row.monthly_quota - (row.sent_count ?? 0));
      return { ok: true, remaining };
    }

    const row = await this.db
      .prepare(`SELECT monthly_quota, quota_reset_at FROM api_keys WHERE id = ?`)
      .bind(id)
      .first<{ monthly_quota: number | null; quota_reset_at: number | null }>();

    if (!row) return { ok: false, reason: "Key not found", resetsAt: null };
    return { ok: false, reason: "Monthly quota exceeded", resetsAt: row.quota_reset_at };
  }

  /** Return unused reservations after a send fails. Never drives sent_count below zero. */
  async refundQuota(id: string, units: number): Promise<void> {
    if (units < 1) return;
    await this.db
      .prepare(`UPDATE api_keys SET sent_count = MAX(0, sent_count - ?) WHERE id = ?`)
      .bind(units, id)
      .run();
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
