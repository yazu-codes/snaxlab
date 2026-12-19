/**
 * CLI for the demo family (same as the button in Owner → Parents).
 *   npm run demo               create / re-create
 *   npm run demo -- --remove   delete
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as s from "../db/schema";
import { createDemo, removeDemo } from "../lib/demo";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
const db = drizzle(pool, { schema: s });

async function main() {
  if (process.argv.includes("--remove")) {
    console.log((await removeDemo(db)) ? "Demo family removed." : "No demo family found.");
    return;
  }
  const r = await createDemo(db);
  r.notes.forEach((n) => console.log(n));
  console.log(`\nParent ${r.email}  password: ${r.password}\n`);
  console.log(r.lines.map((l) => l.replace(/^/gm, "  ")).join("\n\n"));
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error(e instanceof Error ? e.message : e);
    await pool.end();
    process.exit(1);
  });
