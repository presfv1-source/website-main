import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL!,
  max: 10,
  idleTimeoutMillis: 30000,
  // Was 5000ms. A cold / auto-suspended Postgres compute (or a brief pool
  // saturation) can take longer than 5s to hand back a connection; when that
  // happened, pg threw "timeout exceeded when trying to connect" and the
  // inbound-SMS pipeline silently dropped the lead's AI reply. Give a slow or
  // waking database room to answer before we treat it as a failure.
  connectionTimeoutMillis: 15000,
  // Keep pooled sockets alive so an idle connection isn't silently dropped by
  // the network / DB between messages — a common cause of the first query after
  // a quiet period failing to connect.
  keepAlive: true,
});

// An error on an idle pooled client (e.g. the DB dropping the socket after an
// auto-suspend) emits an 'error' event on the pool. Without a listener Node
// treats it as unhandled and can crash the whole server. Log it and let the
// pool discard the bad client; the next acquisition creates a fresh one.
pool.on("error", (err) => {
  console.error(
    "[db] idle client error (non-fatal):",
    err instanceof Error ? err.message : err,
  );
});

export const db = drizzle(pool, { schema });
export { schema };
export type DB = typeof db;

/**
 * Run a DB operation with a few retries on *transient* connection errors
 * (connect timeouts, reset/closed sockets, brief "too many clients" spikes).
 *
 * Use this ONLY to wrap idempotent reads — never a block that also sends SMS or
 * performs a non-idempotent write, or a retry could double-send / double-write.
 * Non-transient errors are re-thrown immediately so real bugs still surface.
 */
export async function withDbRetry<T>(
  fn: () => Promise<T>,
  opts?: { attempts?: number; label?: string },
): Promise<T> {
  const attempts = opts?.attempts ?? 3;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const transient =
        /timeout exceeded when trying to connect|connection terminated|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|too many clients/i.test(
          msg,
        );
      if (!transient || i === attempts - 1) throw err;
      const backoff = 500 * 2 ** i;
      console.warn(
        `[db] transient error${opts?.label ? ` (${opts.label})` : ""}, retry ${i + 1}/${attempts - 1} in ${backoff}ms: ${msg}`,
      );
      await new Promise((r) => setTimeout(r, backoff));
    }
  }
  throw lastErr;
}
