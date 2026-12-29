import { desc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { alertCases } from "./schema/liquidity";
import { reconciliationBreaks } from "./schema/matching";

let pool: Pool | null = null;

function getDb() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }
  if (!pool) {
    pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000 });
  }
  return drizzle(pool);
}

/**
 * Copies recent alert cases into reconciliation_breaks.
 *
 * This module reads DATABASE_URL at call time and does not import the validated
 * server env module, so Next.js can load the API route during build without
 * server env values.
 */
export async function syncAlertCasesToReconciliationBreaks() {
  const db = getDb();
  const cases = await db
    .select()
    .from(alertCases)
    .orderBy(desc(alertCases.createdAt))
    .limit(50);

  for (const c of cases) {
    const breakId = `AI-${c.caseId}`;
    await db
      .insert(reconciliationBreaks)
      .values({
        breakId,
        transactionId: c.caseId,
        entityId: c.entityId,
        reasonCode: c.category,
        category: c.category,
        status: c.status === "OPEN" ? "open" : "suppressed",
        priorityLabel: c.severity.toLowerCase(),
        summary: c.summary,
        source: "ai-alert-bridge",
      })
      .onConflictDoNothing();
  }

  return cases;
}
