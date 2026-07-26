import { uuid } from "./utils/crypto";
import { SEND_LOG_ERROR_MAX_LENGTH, SEND_LOG_LIST_LIMIT, SEND_STATUS } from "./constants";
import type { EmailResult } from "./types";

export type SendStatus = typeof SEND_STATUS[keyof typeof SEND_STATUS];

export interface SendLogEntry {
  keyId: string;
  route: string;
  template?: string | null;
  recipient: string;
  provider: string;
  messageId?: string | null;
  status: SendStatus;
  error?: string | null;
  campaignId?: string | null;
}

export interface SendStats {
  sent: number;
  failed: number;
  total: number;
  failureRate: number;
  byProvider: Record<string, { sent: number; failed: number }>;
}

function truncate(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.length > SEND_LOG_ERROR_MAX_LENGTH
    ? `${value.slice(0, SEND_LOG_ERROR_MAX_LENGTH)}...`
    : value;
}

/** Build a log entry from a provider result, so callers never hand-map status. */
export function entryFromResult(
  result: EmailResult,
  base: Omit<SendLogEntry, "provider" | "messageId" | "status" | "error">
): SendLogEntry {
  return {
    ...base,
    provider: result.provider,
    messageId: result.messageId ?? null,
    status: result.success ? SEND_STATUS.SENT : SEND_STATUS.FAILED,
    error: result.error ?? null,
  };
}

export class SendLog {
  constructor(private db: D1Database) {}

  /**
   * Never throws and never rejects: a delivery record must not be able to turn a
   * successful send into a failed response.
   */
  async record(entries: SendLogEntry[]): Promise<void> {
    if (entries.length === 0) return;

    try {
      const statement = this.db.prepare(
        `INSERT INTO send_log (id, ts, key_id, route, template, recipient, provider, message_id, status, error, campaign_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const now = Date.now();

      await this.db.batch(
        entries.map((e) =>
          statement.bind(
            uuid(),
            now,
            e.keyId,
            e.route,
            e.template ?? null,
            e.recipient,
            e.provider,
            e.messageId ?? null,
            e.status,
            truncate(e.error),
            e.campaignId ?? null
          )
        )
      );
    } catch (err) {
      console.error("sendlog.record failed:", err);
    }
  }

  async list(opts: { limit?: number; keyId?: string; status?: string; campaignId?: string } = {}) {
    const where: string[] = [];
    const binds: (string | number)[] = [];

    if (opts.keyId) {
      where.push("key_id = ?");
      binds.push(opts.keyId);
    }
    if (opts.status) {
      where.push("status = ?");
      binds.push(opts.status);
    }
    if (opts.campaignId) {
      where.push("campaign_id = ?");
      binds.push(opts.campaignId);
    }

    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(opts.limit ?? SEND_LOG_LIST_LIMIT, SEND_LOG_LIST_LIMIT);
    binds.push(limit);

    const rows = await this.db
      .prepare(`SELECT * FROM send_log ${clause} ORDER BY ts DESC LIMIT ?`)
      .bind(...binds)
      .all();

    return rows.results ?? [];
  }

  /** Aggregate counts since a timestamp, for the delivery thresholds in the runbook. */
  async stats(sinceMs: number): Promise<SendStats> {
    const rows = await this.db
      .prepare(
        `SELECT provider, status, COUNT(*) AS c FROM send_log WHERE ts >= ? GROUP BY provider, status`
      )
      .bind(sinceMs)
      .all<{ provider: string; status: string; c: number }>();

    const byProvider: Record<string, { sent: number; failed: number }> = {};
    let sent = 0;
    let failed = 0;

    for (const row of rows.results ?? []) {
      const bucket = (byProvider[row.provider] ??= { sent: 0, failed: 0 });
      if (row.status === SEND_STATUS.SENT) {
        bucket.sent += row.c;
        sent += row.c;
      } else {
        bucket.failed += row.c;
        failed += row.c;
      }
    }

    const total = sent + failed;
    return { sent, failed, total, failureRate: total === 0 ? 0 : failed / total, byProvider };
  }
}
