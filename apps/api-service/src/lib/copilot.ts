import { createHash, randomUUID } from "node:crypto";
import postgres from "postgres";

/**
 * Synchronous, read-only RAG co-pilot path. It runs fully inside api-service:
 * mask query -> embed -> retrieve SOPs (pgvector, keyword fallback) ->
 * generate (LLM if configured, template otherwise) -> verify numbers ->
 * block on failure -> save briefing and citations.
 */

export interface SopCitation {
  sopId: string;
  title: string;
  excerpt: string;
  similarity: number;
  source: "pgvector" | "keyword" | "builtin_sop_fallback";
}

export interface NumericVerificationResult {
  passed: boolean;
  verifiedNumbers: number[];
  ungroundedNumbers: number[];
  policyAction: string;
}

export interface CopilotBriefingInput {
  query: string;
  contextMetrics?: Record<string, unknown>;
  topK?: number;
  caseId?: string | null;
  entityId?: string | null;
  userId?: string | null;
}

export interface CopilotBriefingResponse {
  briefing_id: string;
  briefing: string;
  citations: Array<{
    sop_id: string;
    title: string;
    excerpt: string;
    similarity: number;
    source: string;
  }>;
  numeric_verification: {
    passed: boolean;
    verified_numbers: number[];
    ungrounded_numbers: number[];
    policy_action: string;
  };
  model_name: string;
  guardrail_passed: boolean;
  latency_ms: number;
}

const EMBEDDING_DIMS = 384;
const NUMBER_PATTERN = /(?<![A-Za-z0-9_-])-?\d+(?:\.\d+)?(?![A-Za-z0-9_-])/g;
const MIN_TOP_K = 3;
const MAX_TOP_K = 5;

/** Built-in SOPs used only when the sop_documents table is unavailable or empty. */
const DEFAULT_SOPS: Array<{ sopId: string; title: string; excerpt: string }> = [
  {
    sopId: "SOP-LIQ-001",
    title: "Intraday Liquidity Buffer Breach Protocol",
    excerpt:
      "When projected p10 balance falls below the 10% intraday buffer or minimum buffer threshold, treasury ops must initiate intra-day repo drawdown within 15 minutes and notify the liquidity desk.",
  },
  {
    sopId: "SOP-FRD-002",
    title: "Transaction Anomaly & Velocity Escalation",
    excerpt:
      "Transactions flagged by Isolation Forest with normalized risk >= 0.75 or off-hours velocity spikes must be routed to alert-case-service for dual-control verification before settlement release.",
  },
  {
    sopId: "SOP-FX-003",
    title: "Cross-Border Corridor Liquidity Rebalancing",
    excerpt:
      "If forecasted net outflows exceed 25% of corridor liquidity within a 24 hour horizon, trigger automated sweep from primary nostros and log an immutable audit event.",
  },
];

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface SopRow {
  sop_id: string;
  title: string;
  content: string;
  similarity: number | string | null;
}

let dbClient: ReturnType<typeof postgres> | null = null;

function getDb(): ReturnType<typeof postgres> {
  if (!dbClient) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("DATABASE_URL is not set");
    }
    dbClient = postgres(url, { max: 5 });
  }
  return dbClient;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function tokenizeAccountNumber(accountNumber: string): string {
  const digest = createHash("sha256").update(accountNumber, "utf8").digest("hex").slice(0, 12);
  return `ACCT_TOK_${digest}`;
}

/** Masks IBANs, account numbers, emails and phone numbers before RAG or LLM use. */
export function maskSensitiveData(input: string): string {
  return input
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, (iban) => tokenizeAccountNumber(iban))
    .replace(/\b\d{8,18}\b/g, (account) => tokenizeAccountNumber(account))
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/\+?\d[\d\s()-]{7,}\d/g, "[REDACTED_PHONE]");
}

/**
 * Deterministic 384-dimension hashing embedding. It matches the Python
 * ml-workers embedding so seeded SOP vectors stay compatible.
 */
export function embedText(text: string, dims = EMBEDDING_DIMS): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  for (const token of tokens) {
    const digest = createHash("sha256").update(token, "utf8").digest();
    const idx = digest.readUInt32BE(0) % dims;
    const sign = (digest[4] ?? 0) % 2 === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + sign;
  }
  const norm = Math.sqrt(vec.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vec.map((value) => round4(value / norm));
}

function serializeVector(values: number[]): string {
  return `[${values.join(",")}]`;
}

function keywordTokens(query: string): string[] {
  return (query.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((token) => token.length > 2);
}

function retrieveBuiltinSops(query: string, topK: number): SopCitation[] {
  const tokens = keywordTokens(query);
  return DEFAULT_SOPS.map((sop, index) => {
    const haystack = `${sop.title} ${sop.excerpt}`.toLowerCase();
    const hits = tokens.filter((token) => haystack.includes(token)).length;
    return {
      sop,
      index,
      score: tokens.length > 0 ? hits / tokens.length : 0,
    };
  })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, topK)
    .map(({ sop, score }) => ({
      sopId: sop.sopId,
      title: sop.title,
      excerpt: sop.excerpt,
      similarity: round4(score),
      source: "builtin_sop_fallback",
    }));
}

/** Keyword fallback over sop_documents when vector retrieval returns no rows. */
async function retrieveSopsByKeyword(query: string, topK: number): Promise<SopCitation[]> {
  const tokens = keywordTokens(query);
  let rows: Array<{ sop_id: string; title: string; content: string }> = [];
  try {
    rows = await getDb()<Array<{ sop_id: string; title: string; content: string }>>`
      SELECT sop_id, title, content
      FROM sop_documents
      ORDER BY id ASC
      LIMIT 500
    `;
  } catch (error) {
    console.warn(`copilot keyword retrieval failed: ${error instanceof Error ? error.message : String(error)}`);
    return retrieveBuiltinSops(query, topK);
  }

  if (rows.length === 0) {
    return retrieveBuiltinSops(query, topK);
  }

  const scored = rows
    .map((row, index) => {
      const haystack = `${row.title} ${row.content}`.toLowerCase();
      const hits = tokens.filter((token) => haystack.includes(token)).length;
      return { row, index, score: tokens.length > 0 ? hits / tokens.length : 0 };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, topK);

  if (scored.length === 0) {
    return retrieveBuiltinSops(query, topK);
  }

  return scored.map(({ row, score }) => ({
    sopId: String(row.sop_id),
    title: String(row.title),
    excerpt: String(row.content),
    similarity: round4(score),
    source: "keyword",
  }));
}

/** Retrieve the top 3-5 SOPs by cosine similarity, with a keyword fallback. */
export async function retrieveSops(query: string, topK = MIN_TOP_K): Promise<SopCitation[]> {
  const limit = Math.min(Math.max(Number.isFinite(topK) ? Math.trunc(topK) : MIN_TOP_K, MIN_TOP_K), MAX_TOP_K);
  const vector = serializeVector(embedText(query));
  try {
    const rows = await getDb()<SopRow[]>`
      SELECT sop_id, title, content, 1 - (embedding <=> ${vector}::vector) AS similarity
      FROM sop_documents
      ORDER BY embedding <=> ${vector}::vector
      LIMIT ${limit}
    `;
    if (rows.length > 0) {
      return rows.map((row) => ({
        sopId: String(row.sop_id),
        title: String(row.title),
        excerpt: String(row.content),
        similarity: round4(Number(row.similarity ?? 0)),
        source: "pgvector" as const,
      }));
    }
  } catch (error) {
    console.warn(`copilot vector retrieval failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return retrieveSopsByKeyword(query, limit);
}

function extractNumericLiterals(text: string): number[] {
  return (text.match(NUMBER_PATTERN) ?? []).map((match) => Number(match));
}

/** Checks that every number in the answer comes from the metrics or cited SOPs. */
export function verifyGroundedNumbers(
  briefing: string,
  contextMetrics: Record<string, unknown>,
  citations: SopCitation[],
): NumericVerificationResult {
  const allowed: number[] = [];
  for (const value of Object.values(contextMetrics)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      allowed.push(value);
    }
  }
  for (const citation of citations) {
    allowed.push(...extractNumericLiterals(citation.excerpt));
    allowed.push(...extractNumericLiterals(citation.title));
  }

  const found = extractNumericLiterals(briefing);
  const verified: number[] = [];
  const ungrounded: number[] = [];
  for (const num of found) {
    if (allowed.some((candidate) => Math.abs(num - candidate) <= 0.01)) {
      verified.push(num);
    } else {
      ungrounded.push(num);
    }
  }

  const passed = ungrounded.length === 0;
  return {
    passed,
    verifiedNumbers: verified,
    ungroundedNumbers: ungrounded,
    policyAction: passed ? "ALLOW" : "BLOCK_UNGROUNDED_NUMBERS",
  };
}

/** True when LLM_API_KEY is set to a non-empty value. */
export function hasLlmSettings(): boolean {
  const key = process.env.LLM_API_KEY;
  return typeof key === "string" && key.trim().length > 0;
}

/** Calls an OpenAI-compatible chat completions endpoint. */
export async function chatCompletion(messages: ChatMessage[]): Promise<{ content: string; model: string }> {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("LLM_API_KEY is not set");
  }
  const baseUrl = (process.env.LLM_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.LLM_MODEL ?? "gpt-4o-mini";
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0 }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    throw new Error(`LLM request failed (${response.status})`);
  }
  const data = (await response.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("LLM returned an empty answer");
  }
  return { content, model: data.model ?? model };
}

function metricsSummary(contextMetrics: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(contextMetrics)) {
    if (typeof value === "number" || typeof value === "string") {
      parts.push(`${key}=${value}`);
    }
  }
  return parts.length > 0 ? parts.join(", ") : "no numeric metrics provided";
}

function buildTemplateAnswer(
  query: string,
  contextMetrics: Record<string, unknown>,
  citations: SopCitation[],
): string {
  const sopLines = citations
    .map((citation) => `[${citation.sopId}] ${citation.title}: ${citation.excerpt}`)
    .join("; ");
  return (
    `Treasury Briefing for query '${query}'. ` +
    `Verified metrics: ${metricsSummary(contextMetrics)}. ` +
    `Applicable SOP guidance: ${sopLines || "no SOP guidance found"}`
  );
}

function buildStrictPrompt(
  query: string,
  contextMetrics: Record<string, unknown>,
  citations: SopCitation[],
): ChatMessage[] {
  const sopText =
    citations.length > 0
      ? citations
          .map((citation) => `[${citation.sopId}] ${citation.title}\n${citation.excerpt}`)
          .join("\n\n")
      : "(no SOP excerpts found)";
  const metricsText =
    Object.entries(contextMetrics)
      .map(([key, value]) => {
        const text = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
        return `${key}=${text}`;
      })
      .join(", ") || "none";

  const system =
    "You are a read-only treasury liquidity co-pilot. " +
    "Use only the SOP excerpts and metrics in the user message. " +
    "Cite the SOP ID in square brackets for every claim, for example [SOP-LIQ-001]. " +
    "Never invent numbers. Only repeat numbers that appear in the SOP excerpts or the given metrics. " +
    "If the SOP excerpts do not answer the question, say so. " +
    "You are read-only. Never approve, release, or move funds or state.";

  const user = `Question: ${query}\n\nGiven metrics: ${metricsText}\n\nSOP excerpts:\n${sopText}`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

interface SaveBriefingArgs {
  briefingId: string;
  userId: string | null;
  caseId: string | null;
  entityId: string | null;
  query: string;
  contextMetrics: Record<string, unknown>;
  response: string;
  modelName: string;
  guardrailPassed: boolean;
  guardrailNotes: string[];
  latencyMs: number;
  citations: SopCitation[];
}

async function saveCopilotBriefing(args: SaveBriefingArgs): Promise<void> {
  const db = getDb();
  await db.begin(async (tx) => {
    await tx`
      INSERT INTO copilot_briefings (
        briefing_id, requested_by, case_id, entity_id, query, context_metrics,
        response, model_name, guardrail_passed, guardrail_notes, latency_ms
      )
      VALUES (
        ${args.briefingId}, ${args.userId}, ${args.caseId}, ${args.entityId}, ${args.query},
        ${JSON.stringify(args.contextMetrics)}::jsonb, ${args.response}, ${args.modelName},
        ${args.guardrailPassed}, ${JSON.stringify(args.guardrailNotes)}::jsonb, ${args.latencyMs}
      )
    `;
    for (const citation of args.citations) {
      await tx`
        INSERT INTO briefing_citations (briefing_id, sop_id, relevance_score, snippet)
        SELECT ${args.briefingId}, ${citation.sopId}, ${citation.similarity}, ${citation.excerpt}
        WHERE EXISTS (SELECT 1 FROM sop_documents WHERE sop_id = ${citation.sopId})
      `;
    }
  });
}

/** Runs the full synchronous co-pilot path and stores the briefing. */
export async function generateCopilotBriefing(input: CopilotBriefingInput): Promise<CopilotBriefingResponse> {
  const startedAt = Date.now();
  const contextMetrics = input.contextMetrics ?? {};
  const maskedQuery = maskSensitiveData(input.query.trim());
  const citations = await retrieveSops(maskedQuery, input.topK ?? MIN_TOP_K);

  let briefing = "";
  let modelName = "template";
  if (hasLlmSettings()) {
    try {
      const result = await chatCompletion(buildStrictPrompt(maskedQuery, contextMetrics, citations));
      briefing = result.content;
      modelName = result.model;
    } catch (error) {
      console.warn(`copilot LLM call failed, using template: ${error instanceof Error ? error.message : String(error)}`);
      briefing = buildTemplateAnswer(maskedQuery, contextMetrics, citations);
    }
  } else {
    briefing = buildTemplateAnswer(maskedQuery, contextMetrics, citations);
  }

  const verification = verifyGroundedNumbers(briefing, contextMetrics, citations);
  if (verification.passed) {
    // Keep the answer as generated.
  } else {
    const sopRefs = citations.map((citation) => citation.sopId).join(", ") || "none";
    briefing = `Answer blocked: ungrounded numbers were found. Refer to these SOPs only: ${sopRefs}.`;
  }

  const guardrailNotes = verification.passed
    ? ["numeric_grounding_passed"]
    : [`blocked_ungrounded_numbers:${verification.ungroundedNumbers.join(",")}`];
  const briefingId = `briefing-${randomUUID()}`;
  const latencyMs = Date.now() - startedAt;

  await saveCopilotBriefing({
    briefingId,
    userId: input.userId ?? null,
    caseId: input.caseId ?? null,
    entityId: input.entityId ?? null,
    query: maskedQuery,
    contextMetrics,
    response: briefing,
    modelName,
    guardrailPassed: verification.passed,
    guardrailNotes,
    latencyMs,
    citations,
  });

  return {
    briefing_id: briefingId,
    briefing,
    citations: citations.map((citation) => ({
      sop_id: citation.sopId,
      title: citation.title,
      excerpt: citation.excerpt,
      similarity: citation.similarity,
      source: citation.source,
    })),
    numeric_verification: {
      passed: verification.passed,
      verified_numbers: verification.verifiedNumbers,
      ungrounded_numbers: verification.ungroundedNumbers,
      policy_action: verification.policyAction,
    },
    model_name: modelName,
    guardrail_passed: verification.passed,
    latency_ms: latencyMs,
  };
}
