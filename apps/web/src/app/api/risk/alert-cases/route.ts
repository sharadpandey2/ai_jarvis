import { NextResponse } from "next/server";
import { listAlertCases } from "@Cash-Liquidity/db/alert-cases";
import { resolveWorkspaceActor } from "@/lib/workspace-actor";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Recent alert cases saved by worker-service, for the risk workspace. */
export async function GET() {
  const access = await resolveWorkspaceActor({
    requiredRole: "risk-controller",
    label: "risk alert cases",
  });
  if ("response" in access) return access.response;

  try {
    const alertCases = await listAlertCases(25);
    return NextResponse.json({ alertCases }, { headers: NO_STORE });
  } catch (error) {
    console.error("[risk/alert-cases] read failed", error);
    return NextResponse.json(
      { error: "Could not read alert cases from the shared database." },
      { status: 503, headers: NO_STORE },
    );
  }
}
