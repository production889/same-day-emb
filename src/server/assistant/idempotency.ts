import "server-only";

import { pool } from "../db";
import { ApiError } from "./errors";
import { sha256 } from "./oauth";

/**
 * Runs `work` once per idempotency key, per connected assistant and operation. A retry with the same key
 * and the same request gets the first answer back and changes nothing. The same key with a different
 * request is refused. A failed attempt frees the key so it can be tried again. Keys last a day.
 */
export async function onceForKey<T>(grantId: string, key: string, operation: string, request: unknown, work: () => Promise<T>): Promise<T> {
  const requestHash = sha256(JSON.stringify(request));
  const database = await pool();
  await database.query("DELETE FROM api_idempotency WHERE created_at < now() - interval '1 day'");
  const claimed = await database.query(
    "INSERT INTO api_idempotency (grant_id, key, operation, request_hash) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
    [grantId, key, operation, requestHash],
  );
  if (claimed.rowCount !== 1) {
    const existing = (await database.query<{ request_hash: string; response: T | null }>(
      "SELECT request_hash, response FROM api_idempotency WHERE grant_id = $1 AND key = $2 AND operation = $3",
      [grantId, key, operation],
    )).rows[0];
    if (existing && existing.request_hash !== requestHash) {
      throw new ApiError(422, "idempotency_key_reused", "This idempotency key was already used for a different request. Use a new key.");
    }
    if (existing?.response != null) return existing.response;
    throw new ApiError(409, "request_in_progress", "A request with this idempotency key is still running. Try again in a few seconds.");
  }
  try {
    const result = await work();
    await database.query("UPDATE api_idempotency SET response = $4::jsonb WHERE grant_id = $1 AND key = $2 AND operation = $3", [grantId, key, operation, JSON.stringify(result)]);
    return result;
  } catch (error) {
    await database.query("DELETE FROM api_idempotency WHERE grant_id = $1 AND key = $2 AND operation = $3", [grantId, key, operation]).catch(() => undefined);
    throw error;
  }
}
