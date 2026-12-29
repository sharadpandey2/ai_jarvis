import { Pool } from "pg";

export interface AlertCaseRow {
  case_id: string;
  entity_id: string;
  severity: string;
  category: string;
  status: string;
  summary: string;
  metadata: Record<string, unknown> | null;
  created_at: string | Date;
  updated_at: string | Date;
}

let pool: Pool | null = null;

function getPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }
  if (!pool) {
    pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000 });
  }
  return pool;
}

/**
 * Recent alert cases created by worker-service (anomaly, graph, reconciliation).
 *
 * This module reads DATABASE_URL at call time and does not import the validated
 * server env module, so Next.js can load the API route during build without
 * server env values.
 */
export async function listAlertCases(limit = 25): Promise<AlertCaseRow[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const result = await getPool().query(
    `SELECT
      case_id,
      entity_id,
      severity,
      category,
      status,
      summary,
      metadata,
      created_at,
      updated_at
    FROM alert_cases
    ORDER BY created_at DESC, id DESC
    LIMIT $1`,
    [safeLimit],
  );
  return result.rows as AlertCaseRow[];
}
