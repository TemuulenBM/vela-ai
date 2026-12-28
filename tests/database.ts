import { readdirSync, readFileSync } from "node:fs";
import { neonConfig, Pool } from "@neondatabase/serverless";

neonConfig.wsProxy = (host, port) => `${process.env.WS_PROXY}/v1?address=${host}:${port}`;
neonConfig.useSecureWebSocket = false;
neonConfig.pipelineConnect = false;

const MIGRATIONS = "server/db/migrations";

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

/** Creates the schema from the project's own migrations. */
export async function migrate() {
  await pool.query("CREATE EXTENSION IF NOT EXISTS vector");
  for (const file of readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    for (const statement of readFileSync(`${MIGRATIONS}/${file}`, "utf8").split(
      "--> statement-breakpoint",
    )) {
      await pool.query(statement);
    }
  }
}
