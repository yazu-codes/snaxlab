/**
 * Applies database migrations. Runs as Railway's pre-deploy step
 * (`npm run release`). Never hangs: each connection attempt times out after
 * 10 s, and it retries for ~2 minutes while Postgres or private networking
 * is still starting, then fails with a clear message.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

const ATTEMPTS = 12;
const WAIT_MS = 5_000;

function describeTarget(url: string | undefined) {
  if (!url) return "(DATABASE_URL is not set)";
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || 5432}`;
  } catch {
    return "(DATABASE_URL is not a valid URL)";
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("[migrate] DATABASE_URL is not set. On Railway it must reference the Postgres service.");
    process.exit(1);
  }
  const target = describeTarget(url);
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 10_000, max: 1 });
    try {
      await pool.query("select 1");
      await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
      console.log("[migrate] migrations applied");
      await pool.end();
      return;
    } catch (e) {
      await pool.end().catch(() => {});
      const msg = e instanceof Error ? e.message : String(e);
      const connection = /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|timeout|Connection terminated|starting up/i.test(msg);
      if (!connection) {
        console.error(`[migrate] migration failed: ${msg}`);
        process.exit(1);
      }
      console.log(`[migrate] database ${target} not reachable (attempt ${attempt}/${ATTEMPTS}): ${msg}`);
      if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, WAIT_MS));
    }
  }
  console.error(`[migrate] DATABASE UNREACHABLE: gave up connecting to ${target}. Check that the Postgres service is running.`);
  process.exit(1);
}

main();
