import { uuid } from "./utils/crypto";

export interface AuditEntry {
  action: string;
  targetId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  meta?: Record<string, unknown>;
}

export class AuditLog {
  constructor(private db: D1Database) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.db
        .prepare(
          `INSERT INTO admin_audit (id, ts, action, target_id, ip, user_agent, meta) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          uuid(),
          Date.now(),
          entry.action,
          entry.targetId ?? null,
          entry.ip ?? null,
          entry.userAgent ?? null,
          entry.meta ? JSON.stringify(entry.meta) : null
        )
        .run();
    } catch (err) {
      console.error("audit.log failed:", err);
    }
  }

  async list(limit = 100): Promise<Array<Record<string, unknown>>> {
    const rows = await this.db
      .prepare(`SELECT * FROM admin_audit ORDER BY ts DESC LIMIT ?`)
      .bind(limit)
      .all();
    return (rows.results ?? []).map((r: any) => ({
      ...r,
      meta: r.meta ? JSON.parse(r.meta as string) : null,
    }));
  }
}
