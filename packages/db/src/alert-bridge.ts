import { desc } from "drizzle-orm";
import { db } from "./index";
import { alertCases } from "./schema/liquidity";
import { reconciliationBreaks } from "./schema/matching";

export async function syncAlertCasesToReconciliationBreaks() {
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
