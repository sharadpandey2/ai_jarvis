import { createHash } from "node:crypto";

export const EMBEDDING_DIMENSIONS = 384;
export const LOCAL_EMBEDDING_MODEL = "local-hash-v1";

export interface EmbeddingSettings {
  apiKey: string;
  baseUrl: string;
  model: string;
  modelId: string;
  provider: boolean;
}

export interface LlmSettings {
  apiKey: string;
  baseUrl: string;
  model: string;
}

function trimBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

export function getEmbeddingSettings(): EmbeddingSettings {
  const apiKey = (
    process.env.EMBEDDING_API_KEY ??
    process.env.LLM_API_KEY ??
    process.env.OPENAI_API_KEY ??
    ""
  ).trim();
  const defaultBase = "https://api.openai.com/v1";
  const baseUrl = trimBaseUrl(
    process.env.EMBEDDING_BASE_URL ?? process.env.LLM_BASE_URL ?? defaultBase,
  );
  const model = (process.env.EMBEDDING_MODEL ?? "text-embedding-3-small").trim();

  if (!apiKey) {
    return {
      apiKey: "",
      baseUrl,
      model: LOCAL_EMBEDDING_MODEL,
      modelId: `${LOCAL_EMBEDDING_MODEL}:${EMBEDDING_DIMENSIONS}`,
      provider: false,
    };
  }

  let host = baseUrl;
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    // Keep the raw base URL as part of the model id.
  }

  return {
    apiKey,
    baseUrl: baseUrl || defaultBase,
    model,
    modelId: `${host}:${model}:${EMBEDDING_DIMENSIONS}`,
    provider: true,
  };
}

export function getLlmSettings(): LlmSettings | null {
  const apiKey = (process.env.LLM_API_KEY ?? process.env.OPENAI_API_KEY ?? "").trim();
  if (!apiKey) return null;
  const baseUrl = trimBaseUrl(
    process.env.LLM_BASE_URL ?? process.env.EMBEDDING_BASE_URL ?? "https://api.openai.com/v1",
  );
  const model = (process.env.LLM_MODEL ?? "gpt-4o-mini").trim();
  return { apiKey, baseUrl: baseUrl || "https://api.openai.com/v1", model };
}

/** Deterministic lexical embedding used when no embedding provider is configured. */
export function hashEmbedding(text: string, dims = EMBEDDING_DIMENSIONS): number[] {
  const vector = new Array<number>(dims).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  for (const token of tokens) {
    const digest = createHash("sha256").update(token, "utf8").digest();
    const index = digest.readUInt32BE(0) % dims;
    const sign = digest[4]! % 2 === 0 ? 1 : -1;
    vector[index] = (vector[index] ?? 0) + sign;
  }
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  return vector.map((value) => Number((value / norm).toFixed(6)));
}

export async function embedText(text: string): Promise<{ vector: number[]; modelId: string }> {
  const settings = getEmbeddingSettings();
  if (!settings.provider) {
    return { vector: hashEmbedding(text), modelId: settings.modelId };
  }

  let response: Response;
  try {
    response = await fetch(`${settings.baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.model,
        input: text,
        dimensions: EMBEDDING_DIMENSIONS,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new Error(
      `Embedding request failed: ${error instanceof Error ? error.message : "network error"}`,
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Embedding provider returned ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`,
    );
  }

  const payload = (await response.json()) as {
    data?: Array<{ embedding?: number[] }>;
  };
  const vector = payload.data?.[0]?.embedding;
  if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Embedding provider returned ${Array.isArray(vector) ? vector.length : "no"} values; expected ${EMBEDDING_DIMENSIONS}.`,
    );
  }
  return { vector, modelId: settings.modelId };
}

export async function chatCompletion(
  systemPrompt: string,
  userPrompt: string,
  settings: LlmSettings,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${settings.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.1,
        max_tokens: 500,
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new Error(
      `LLM request failed: ${error instanceof Error ? error.message : "network error"}`,
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `LLM provider returned ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`,
    );
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("LLM provider returned an empty answer.");
  }
  return content;
}

/** Masks account numbers, IBANs, emails and phone numbers before embedding or LLM calls. */
export function maskSensitiveData(input: string): string {
  const tokenize = (value: string) =>
    `ACCT_TOK_${createHash("sha256").update(value, "utf8").digest("hex").slice(0, 12)}`;
  return input
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, (iban) => tokenize(iban))
    .replace(/\b\d{8,18}\b/g, (acct) => tokenize(acct))
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/\+?\d[\d\s()-]{7,}\d/g, "[REDACTED_PHONE]");
}
