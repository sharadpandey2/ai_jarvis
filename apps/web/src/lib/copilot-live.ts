import { readLiveCopilotMetrics } from "@Cash-Liquidity/db/copilot";
import { buildCopilotMetrics } from "@/lib/copilot-metrics";
import { TREASURY_ROLES, isValidRole, type TreasuryRoleId } from "@/lib/role-access";
import { readWorkspaceState } from "@/lib/workspace-actions";
import type { WorkspaceKey } from "@/lib/workspace-model";

export interface LiveCopilotContext {
  role: TreasuryRoleId;
  workspace: WorkspaceKey;
  metrics: Record<string, number>;
  source: "live";
}

/**
 * Builds co-pilot numbers on the server from the shared workspace tables and
 * the live pipeline tables (transactions, anomaly scores, alert cases, model runs).
 * The browser never sends sample metrics.
 */
export async function buildLiveCopilotContext(
  roleInput: string,
): Promise<LiveCopilotContext> {
  if (!isValidRole(roleInput)) {
    throw new Error(`Unknown role: ${roleInput}`);
  }
  const role: TreasuryRoleId = roleInput;
  const workspace = TREASURY_ROLES[role].workspace as WorkspaceKey;
  const [snapshot, live] = await Promise.all([
    readWorkspaceState(workspace),
    readLiveCopilotMetrics(),
  ]);
  return {
    role,
    workspace,
    metrics: {
      ...buildCopilotMetrics(role, snapshot.state),
      ...live,
    },
    source: "live",
  };
}
