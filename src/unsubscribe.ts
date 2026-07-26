import { base64UrlDecode, base64UrlEncode, hmacSha256Hex, timingSafeEqual } from "./utils/crypto";
import { DEFAULT_LIST, UNSUBSCRIBE_SOURCES } from "./constants";

export type UnsubscribeSource = typeof UNSUBSCRIBE_SOURCES[keyof typeof UNSUBSCRIBE_SOURCES];

export interface UnsubscribeClaim {
  email: string;
  list: string;
}

const TOKEN_SEPARATOR = ".";
const PAYLOAD_SEPARATOR = "\n";

function payloadFor(claim: UnsubscribeClaim): string {
  return `${claim.email}${PAYLOAD_SEPARATOR}${claim.list}`;
}

/**
 * Stateless opt-out token: base64url(email\nlist).hmac. Nothing is persisted at
 * issue time, so a token can be minted per recipient on every send without a write.
 */
export async function signUnsubscribeToken(secret: string, claim: UnsubscribeClaim): Promise<string> {
  const payload = payloadFor(claim);
  const signature = await hmacSha256Hex(secret, payload);
  return `${base64UrlEncode(payload)}${TOKEN_SEPARATOR}${signature}`;
}

export async function verifyUnsubscribeToken(
  secret: string,
  token: string
): Promise<UnsubscribeClaim | null> {
  const separatorIndex = token.lastIndexOf(TOKEN_SEPARATOR);
  if (separatorIndex <= 0) return null;

  const encodedPayload = token.slice(0, separatorIndex);
  const providedSignature = token.slice(separatorIndex + 1);

  const payload = base64UrlDecode(encodedPayload);
  if (payload === null) return null;

  const expectedSignature = await hmacSha256Hex(secret, payload);
  if (!timingSafeEqual(providedSignature, expectedSignature)) return null;

  const breakIndex = payload.indexOf(PAYLOAD_SEPARATOR);
  if (breakIndex <= 0) return null;

  const email = payload.slice(0, breakIndex);
  const list = payload.slice(breakIndex + 1);
  if (!email || !list) return null;

  return { email, list };
}

export function unsubscribeUrl(baseUrl: string, route: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${route}?token=${encodeURIComponent(token)}`;
}

export class UnsubscribeStore {
  constructor(private db: D1Database) {}

  async add(params: {
    email: string;
    list?: string;
    source: UnsubscribeSource;
    campaignId?: string | null;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO unsubscribes (email, list, ts, source, campaign_id)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(email, list) DO UPDATE SET ts = excluded.ts, source = excluded.source`
      )
      .bind(
        params.email.toLowerCase(),
        params.list ?? DEFAULT_LIST,
        Date.now(),
        params.source,
        params.campaignId ?? null
      )
      .run();
  }

  async remove(email: string, list: string = DEFAULT_LIST): Promise<boolean> {
    const res = await this.db
      .prepare(`DELETE FROM unsubscribes WHERE email = ? AND list = ?`)
      .bind(email.toLowerCase(), list)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  async has(email: string, list: string = DEFAULT_LIST): Promise<boolean> {
    const row = await this.db
      .prepare(`SELECT 1 AS present FROM unsubscribes WHERE email = ? AND list = ?`)
      .bind(email.toLowerCase(), list)
      .first<{ present: number }>();
    return row !== null;
  }

  /**
   * Split a recipient list into deliverable and suppressed, in one query rather
   * than one per recipient.
   */
  async partition(
    emails: string[],
    list: string = DEFAULT_LIST
  ): Promise<{ deliverable: string[]; suppressed: string[] }> {
    if (emails.length === 0) return { deliverable: [], suppressed: [] };

    const placeholders = emails.map(() => "?").join(", ");
    const rows = await this.db
      .prepare(`SELECT email FROM unsubscribes WHERE list = ? AND email IN (${placeholders})`)
      .bind(list, ...emails.map((e) => e.toLowerCase()))
      .all<{ email: string }>();

    const optedOut = new Set((rows.results ?? []).map((r) => r.email));
    const deliverable: string[] = [];
    const suppressed: string[] = [];

    for (const email of emails) {
      if (optedOut.has(email.toLowerCase())) suppressed.push(email);
      else deliverable.push(email);
    }

    return { deliverable, suppressed };
  }

  async list(limit: number): Promise<Array<Record<string, unknown>>> {
    const rows = await this.db
      .prepare(`SELECT * FROM unsubscribes ORDER BY ts DESC LIMIT ?`)
      .bind(limit)
      .all();
    return rows.results ?? [];
  }
}
