"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BrainCircuit } from "lucide-react";
import { useWorkspaceState } from "@/hooks/use-workspace-state";
import { buildCopilotMetrics } from "@/lib/copilot-metrics";
import {
  TREASURY_ROLES,
  readStoredRole,
  type TreasuryRoleId,
} from "@/lib/role-access";
import {
  buildReconciliationSeed,
  buildRiskSeed,
  buildSettlementsSeed,
  emptyLiquidityState,
  type WorkspaceKey,
} from "@/lib/workspace-model";

interface CopilotCitation {
  sop_id: string;
  title: string;
  excerpt: string;
  similarity: number;
  source: string;
}

interface CopilotResult {
  briefing_id: string;
  briefing: string;
  citations: CopilotCitation[];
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

interface RecentBriefing {
  briefing_id: string;
  query: string;
  response: string | null;
  model_name: string | null;
  guardrail_passed: boolean;
  created_at: string;
}

function seedForRole(role: TreasuryRoleId): unknown {
  switch (role) {
    case "liquidity-manager":
      return emptyLiquidityState();
    case "recon-analyst":
      return buildReconciliationSeed();
    case "settlements-specialist":
      return buildSettlementsSeed();
    case "risk-controller":
      return buildRiskSeed();
  }
}

export function CopilotBrief() {
  const [role, setRole] = useState<TreasuryRoleId>("liquidity-manager");
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CopilotResult | null>(null);
  const [history, setHistory] = useState<RecentBriefing[]>([]);

  useEffect(() => {
    const stored = readStoredRole();
    if (stored) setRole(stored);
  }, []);

  const workspace = TREASURY_ROLES[role].workspace as WorkspaceKey;
  const fallback = useMemo(() => seedForRole(role), [role]);
  const { state } = useWorkspaceState<unknown>(workspace, fallback);
  const metrics = useMemo(() => buildCopilotMetrics(role, state), [role, state]);
  const metricEntries = useMemo(() => Object.entries(metrics), [metrics]);

  const loadHistory = useCallback(async () => {
    try {
      const response = await fetch("/api/copilot/briefings", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { briefings?: RecentBriefing[] };
      setHistory(Array.isArray(data.briefings) ? data.briefings.slice(0, 5) : []);
    } catch {
      // History is optional. Keep the last list on network errors.
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, role]);

  const ask = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const query = question.trim();
      if (!query || asking) return;
      setAsking(true);
      setError(null);
      try {
        const response = await fetch("/api/copilot/briefing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query, context_metrics: metrics }),
        });
        const data = (await response.json()) as CopilotResult | { error?: string };
        if (!response.ok || !("briefing" in data)) {
          throw new Error(
            "error" in data && data.error
              ? data.error
              : "Could not get a co-pilot answer.",
          );
        }
        setResult(data);
        setQuestion("");
        void loadHistory();
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : "Could not get a co-pilot answer.",
        );
      } finally {
        setAsking(false);
      }
    },
    [asking, loadHistory, metrics, question],
  );

  return (
    <section className="rounded-xl border border-white/80 bg-white/75 p-5 shadow-lg shadow-sky-100/50 backdrop-blur-sm">
      <div className="flex items-center gap-2">
        <BrainCircuit className="h-4 w-4 text-sky-600" />
        <h2 className="text-sm font-semibold text-slate-900">
          Guardrailed SOP RAG Co-Pilot
        </h2>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Read-only. Answers use only SOP text and the workspace numbers below.
      </p>

      <div className="mt-3">
        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
          Current workspace metrics
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {metricEntries.length > 0 ? (
            metricEntries.map(([key, value]) => (
              <span
                key={key}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700"
              >
                {key}: {String(value)}
              </span>
            ))
          ) : (
            <span className="text-xs text-slate-500">No metrics yet.</span>
          )}
        </div>
      </div>

      <form onSubmit={ask} className="mt-4 space-y-2">
        <label htmlFor="copilot-question" className="sr-only">
          Ask the co-pilot
        </label>
        <textarea
          id="copilot-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          rows={2}
          maxLength={2000}
          placeholder="Ask about a liquidity rule, break, or next step..."
          className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            {question.length}/2000
          </span>
          <button
            type="submit"
            disabled={asking || question.trim().length === 0}
            className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {asking ? "Working..." : "Ask co-pilot"}
          </button>
        </div>
      </form>

      {error ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="mt-4 space-y-3 rounded-lg border border-sky-100 bg-sky-50/70 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
              Draft only — human review
            </span>
            <span
              className={
                result.guardrail_passed
                  ? "rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                  : "rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700"
              }
            >
              {result.guardrail_passed ? "Numbers verified" : "Blocked"}
            </span>
            <span className="ml-auto font-mono text-[11px] text-slate-500">
              {result.model_name} · {result.latency_ms} ms
            </span>
          </div>

          <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-800">
            {result.briefing}
          </p>

          {!result.guardrail_passed &&
          result.numeric_verification.ungrounded_numbers.length > 0 ? (
            <p className="text-[11px] text-rose-600">
              Unverified numbers:{" "}
              {result.numeric_verification.ungrounded_numbers.join(", ")}
            </p>
          ) : null}

          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Cited SOPs
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {result.citations.map((citation) => (
                <li
                  key={citation.sop_id}
                  className="rounded-lg border border-sky-100 bg-white/80 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800">
                      {citation.sop_id} — {citation.title}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-sky-600">
                      score: {citation.similarity.toFixed(2)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    {citation.excerpt}
                  </p>
                </li>
              ))}
              {result.citations.length === 0 ? (
                <li className="text-xs text-slate-500">No SOP citations.</li>
              ) : null}
            </ul>
          </div>
        </div>
      ) : null}

      {history.length > 0 ? (
        <div className="mt-4">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Recent briefings
          </p>
          <ul className="mt-1.5 space-y-1">
            {history.map((item) => (
              <li
                key={item.briefing_id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-white/70 px-3 py-1.5 text-[11px]"
              >
                <span className="truncate text-slate-700">{item.query}</span>
                <span className="shrink-0 text-slate-400">
                  {new Date(item.created_at).toLocaleString()}
                </span>
                <span
                  className={
                    item.guardrail_passed
                      ? "shrink-0 font-medium text-emerald-600"
                      : "shrink-0 font-medium text-rose-600"
                  }
                >
                  {item.guardrail_passed ? "Numbers verified" : "Blocked"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
