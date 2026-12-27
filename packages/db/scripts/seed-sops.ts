import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { seedSopDocuments } from "../src/rag/seed";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
dotenv.config({ path: path.join(repoRoot, ".env.local") });
dotenv.config({ path: path.join(repoRoot, "apps/api-gateway/.env") });

const result = await seedSopDocuments();
console.log(
  `Seeded SOPs: ${result.inserted} inserted, ${result.updated} updated, ${result.unchanged} unchanged (total ${result.total}) with ${result.embeddingModel}.`,
);
