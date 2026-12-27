import type { TreasuryRoleId } from "@/lib/role-access";
import type {
  LiquidityState,
  ReconciliationState,
  RiskState,
  SettlementsState,
} from "@/lib/workspace-model";

function list<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Builds the numeric context metrics for a role from its current workspace state.
 * The co-pilot only uses these numbers, plus SOP text, for grounded answers.
 */
export function buildCopilotMetrics(
  role: TreasuryRoleId,
  state: unknown,
): Record<string, number> {
  switch (role) {
    case "liquidity-manager": {
      const s = (state ?? {}) as Partial<LiquidityState>;
      const funding = list(s.funding);
      const breaches = list(s.bcbsBreaches);
      const anomalies = list(s.anomalies);
      return {
        funding_options: funding.length,
        funding_pending_approval: funding.filter((item) => item.status === "suggested").length,
        funding_approved: funding.filter((item) => item.status === "approved").length,
        bcbs_breaches_open: breaches.filter((item) => item.status === "open").length,
        liquidity_anomalies_open: anomalies.filter((item) => item.status === "open").length,
      };
    }
    case "recon-analyst": {
      const s = (state ?? {}) as Partial<ReconciliationState>;
      const queue = list(s.breakQueue);
      const resolved = list(s.resolvedBreaks);
      const decisions = list(s.decisions);
      const candidates = list(s.retrainingCandidates);
      return {
        total_breaks: queue.length,
        open_breaks: queue.filter(
          (item) => item.status === "open" && !resolved.includes(item.id),
        ).length,
        resolved_breaks: resolved.length,
        analyst_decisions: decisions.length,
        retraining_queued: candidates.filter((item) => item.status === "queued").length,
      };
    }
    case "settlements-specialist": {
      const s = (state ?? {}) as Partial<SettlementsState>;
      const queue = list(s.queue);
      const releases = list(s.releases);
      const payments = list(s.payments);
      const sweeps = list(s.sweeps);
      return {
        queue_items: queue.length,
        flagged_queue_items: list(s.flaggedQueueIds).length,
        pending_releases: releases.filter((item) => item.status === "pending_dual_control").length,
        pending_payments: payments.filter((item) => item.status !== "released").length,
        ready_sweeps: sweeps.filter((item) => item.status === "ready").length,
      };
    }
    case "risk-controller": {
      const s = (state ?? {}) as Partial<RiskState>;
      const policies = list(s.policies);
      const escalations = list(s.escalations);
      const controls = list(s.complianceControls);
      const sodChecks = list(s.sodChecks);
      const models = list(s.models);
      return {
        policies: policies.length,
        breached_policies: policies.filter((item) => item.status === "breached").length,
        pending_escalations: escalations.filter((item) => item.status === "pending").length,
        breached_controls: controls.filter((item) => item.status === "breach").length,
        sod_conflicts: sodChecks.filter((item) => item.status === "conflict").length,
        blocked_models: models.filter((item) => item.gateStatus === "blocked").length,
      };
    }
  }
}
