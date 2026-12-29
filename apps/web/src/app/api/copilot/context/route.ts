import { NextResponse } from "next/server";
import { buildLiveCopilotContext } from "@/lib/copilot-live";
import { resolveWorkspaceActor } from "@/lib/workspace-actor";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Live co-pilot context computed on the server from Postgres. Read-only. */
export async function GET() {
  const access = await resolveWorkspaceActor({ requiredRole: null, label: "co-pilot" });
  if ("response" in access) return access.response;

  try {
    const context = await buildLiveCopilotContext(access.actor.role);
    return NextResponse.json(context, { headers: NO_STORE });
  } catch (error) {
    console.error("[copilot/context] request failed", error);
    const message =
      error instanceof Error && error.message.includes("DATABASE_URL")
        ? "The shared database is not configured. Add DATABASE_URL to .env.local."
        : "Could not load live co-pilot data. Try again.";
    return NextResponse.json({ error: message }, { status: 503, headers: NO_STORE });
  }
}
