import { Pool } from "pg";

type AccessStoreGlobal = typeof globalThis & {
  __cashLiquidityAccessPool?: Pool;
  __cashLiquidityAccessTable?: Promise<void>;
};

const storeGlobal = globalThis as AccessStoreGlobal;

export type AccessWorkspaceId =
  | "liquidity"
  | "reconciliation"
  | "settlements"
  | "risk";

export interface AccessAccount {
  email: string;
  name: string;
  workspaces: AccessWorkspaceId[];
  updatedAt: string;
}

const DEMO_ACCOUNTS: Array<{
  email: string;
  name: string;
  workspaces: AccessWorkspaceId[];
}> = [
  {
    email: "demo.liquidity@example.com",
    name: "Demo Liquidity Manager",
    workspaces: ["liquidity"],
  },
  {
    email: "demo.recon@example.com",
    name: "Demo Recon Analyst",
    workspaces: ["reconciliation"],
  },
  {
    email: "demo.settle@example.com",
    name: "Demo Treasury Ops",
    workspaces: ["settlements"],
  },
  {
    email: "demo.risk@example.com",
    name: "Demo Risk Controller",
    workspaces: ["risk"],
  },
];

function getPool(): Pool {
  if (!storeGlobal.__cashLiquidityAccessPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set. Add it to the project .env.local file.");
    }
    storeGlobal.__cashLiquidityAccessPool = new Pool({
      connectionString,
      max: 3,
      idleTimeoutMillis: 10_000,
    });
  }
  return storeGlobal.__cashLiquidityAccessPool;
}

async function ensureTable(): Promise<void> {
  if (!storeGlobal.__cashLiquidityAccessTable) {
    storeGlobal.__cashLiquidityAccessTable = (async () => {
      const pool = getPool();
      await pool.query(
        `CREATE TABLE IF NOT EXISTS workspace_access (
          email text PRIMARY KEY,
          name text NOT NULL DEFAULT '',
          workspaces jsonb NOT NULL DEFAULT '[]'::jsonb,
          updated_at timestamptz NOT NULL DEFAULT now()
        )`,
      );
      const existing = await pool.query("SELECT 1 FROM workspace_access LIMIT 1");
      if ((existing.rowCount ?? 0) === 0) {
        for (const account of DEMO_ACCOUNTS) {
          await pool.query(
            `INSERT INTO workspace_access (email, name, workspaces)
             VALUES ($1, $2, $3::jsonb)
             ON CONFLICT (email) DO NOTHING`,
            [account.email, account.name, JSON.stringify(account.workspaces)],
          );
        }
      }
    })().catch((error: unknown) => {
      storeGlobal.__cashLiquidityAccessTable = undefined;
      throw error;
    });
  }
  await storeGlobal.__cashLiquidityAccessTable;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function mapRow(row: {
  email: string;
  name: string;
  workspaces: unknown;
  updated_at: Date | string;
}): AccessAccount {
  const raw = Array.isArray(row.workspaces) ? row.workspaces : [];
  return {
    email: row.email,
    name: row.name,
    workspaces: raw.filter(
      (value): value is AccessWorkspaceId =>
        value === "liquidity" ||
        value === "reconciliation" ||
        value === "settlements" ||
        value === "risk",
    ),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : new Date(row.updated_at).toISOString(),
  };
}

export async function listAccessAccounts(): Promise<AccessAccount[]> {
  await ensureTable();
  const result = await getPool().query(
    `SELECT email, name, workspaces, updated_at
     FROM workspace_access
     ORDER BY email ASC`,
  );
  return result.rows.map(mapRow);
}

export async function getAccessForEmail(
  email: string,
): Promise<AccessAccount | null> {
  await ensureTable();
  const result = await getPool().query(
    `SELECT email, name, workspaces, updated_at
     FROM workspace_access
     WHERE email = $1
     LIMIT 1`,
    [normalizeEmail(email)],
  );
  const row = result.rows[0];
  return row ? mapRow(row) : null;
}

export async function upsertAccessAccount(input: {
  email: string;
  name?: string;
  workspaces: AccessWorkspaceId[];
}): Promise<AccessAccount> {
  await ensureTable();
  const email = normalizeEmail(input.email);
  const workspaces = [...new Set(input.workspaces)];
  const result = await getPool().query(
    `INSERT INTO workspace_access (email, name, workspaces, updated_at)
     VALUES ($1, $2, $3::jsonb, now())
     ON CONFLICT (email) DO UPDATE SET
       name = COALESCE(NULLIF(EXCLUDED.name, ''), workspace_access.name),
       workspaces = EXCLUDED.workspaces,
       updated_at = now()
     RETURNING email, name, workspaces, updated_at`,
    [email, input.name?.trim() ?? "", JSON.stringify(workspaces)],
  );
  return mapRow(result.rows[0]);
}

export async function deleteAccessAccount(email: string): Promise<boolean> {
  await ensureTable();
  const result = await getPool().query(
    "DELETE FROM workspace_access WHERE email = $1",
    [normalizeEmail(email)],
  );
  return (result.rowCount ?? 0) > 0;
}
