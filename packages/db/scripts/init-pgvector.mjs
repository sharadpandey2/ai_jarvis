import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
dotenv.config({ path: path.join(repoRoot, ".env.local") });
dotenv.config({ path: path.join(repoRoot, "apps/api-gateway/.env") });

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set");
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("CREATE EXTENSION IF NOT EXISTS vector;");
  const result = await client.query(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector';",
  );
  console.log(`pgvector extension ensured (version ${result.rows[0]?.extversion ?? "unknown"}).`);
} finally {
  await client.end();
}
