import { Pool } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

const connect = (client: Pool) => drizzle({ client, schema });
type TenantTx = Parameters<Parameters<ReturnType<typeof connect>["transaction"]>[0]>[0];

/**
 * Mutation-уудыг нэг transaction дотор ажиллуулж, app.current_tenant_id-ийг тохируулна.
 *
 * `db` нь HTTP-ээр холбогддог бөгөөд transaction дэмждэггүй. Тиймээс энд WebSocket холболт нээнэ.
 * Serverless орчинд холболт нэг хүсэлтээс урт амьдрах боломжгүй тул ажил дуусмагц хаана.
 *
 * App нь database-ийн эзэн role-оор холбогддог тул RLS policy түүнд үйлчлэхгүй.
 * Query бүр өөрөө WHERE tenant_id нөхцөлтэй байх ёстой.
 */
export async function withTenantCtx<T>(
  tenantId: string,
  fn: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    return await connect(pool).transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`);
      return fn(tx);
    });
  } finally {
    await pool.end();
  }
}
