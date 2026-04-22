export async function dbSafe<T>(op: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const data = await op();
    return { ok: true, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    return { ok: false, error: `DB error: ${msg}` };
  }
}
