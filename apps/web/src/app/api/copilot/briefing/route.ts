import { NextResponse } from "next/server";
import {
  copilotBriefingBodySchema,
  generateCopilotBriefing,
  listRecentCopilotBriefings,
} from "@Cash-Liquidity/db/copilot";
import { buildLiveCopilotContext } from "@/lib/copilot-live";
import { resolveWorkspaceActor } from "@/lib/workspace-actor";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function copilotErrorResponse(error: unknown): NextResponse {
  console.error("[copilot] request failed", error);
  const message =
    error instanceof Error && error.message.includes("DATABASE_URL")
      ? "The shared database is not configured. Add DATABASE_URL to .env.local."
      : "Could not complete the co-pilot request. Try again.";
  return NextResponse.json({ error: message }, { status: 503, headers: NO_STORE });
}

/** Same-origin co-pilot briefing endpoint. Read-only: it never changes workspace state. */
export async function POST(request: Request) {
  const access = await resolveWorkspaceActor({ requiredRole: null, label: "co-pilot" });
  if ("response" in access) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400, headers: NO_STORE });
  }

  const parsed = copilotBriefingBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
      { status: 400, headers: NO_STORE },
    );
  }

  const data = parsed.data;
  try {
    // Use live server-side metrics, not metrics sent by the browser.
    const context = await buildLiveCopilotContext(access.actor.role);
    const briefing = await generateCopilotBriefing({
      query: data.query,
      contextMetrics: context.metrics,
      topK: data.top_k ?? data.topK,
      caseId: data.case_id ?? data.caseId ?? null,
      entityId: data.entity_id ?? data.entityId ?? null,
      userId: access.userId,
    });
    return NextResponse.json(
      { ...briefing, context_metrics: context.metrics },
      { headers: NO_STORE },
    );
  } catch (error) {
    return copilotErrorResponse(error);
  }
}

/** Recent briefing history for the current user. */
export async function GET(request: Request) {
  const access = await resolveWorkspaceActor({ requiredRole: null, label: "co-pilot" });
  if ("response" in access) return access.response;

  const url = new URL(request.url);
  const parsedLimit = Number.parseInt(url.searchParams.get("limit") ?? "10", 10);
  const limit = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 10, 1), 50);

  try {
    const briefings = await listRecentCopilotBriefings({ userId: access.userId, limit });
    return NextResponse.json({ briefings }, { headers: NO_STORE });
  } catch (error) {
    return copilotErrorResponse(error);
  }
}
