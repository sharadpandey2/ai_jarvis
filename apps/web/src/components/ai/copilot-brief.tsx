"use client";

import { useEffect, useState } from "react";
import { env } from "@Cash-Liquidity/env/web";
import {
  BrainCircuit,
  CheckCircle2,
  History,
  Loader2,
  Send,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { RECON_COPILOT_BRIEF } from "@/features/reconciliation/data";
import { RISK_COPILOT_BRIEF } from "@/features/risk/data";
import { SETTLEMENTS_COPILOT_BRIEF } from "@/features/settlements/data";
import { TREASURY_COPILOT_BRIEF } from "@/features/treasury/data";
import { useWorkspaceState } from "@/hooks/use-workspace-state";
import { readStoredRole, type TreasuryRoleId } from "@/lib/role-access";
import { buildSharedSeed, type SavedBriefing } from "@/lib/workspace-model";

const BRIEFS: Record<
  TreasuryRoleId,
  { title: string; summary: string; actions: string[] }
> = {
  "liquidity-manager": TREASURY_COPILOT_BRIEF,
  "recon-analyst": RECON_COPILOT_BRIEF,
  "settlements-specialist": SETTLEMENTS_COPILOT_BRIEF,
  "risk-controller": RISK_COPILOT_BRIEF,
};

interface CopilotBriefingResponse {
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

const INITIAL_STATE = buildSharedSeed();

function formatNumbers(values: number[]): string {
  return values.length > 0 ? values.join(", ") : "none";
}

function formatSavedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function CopilotBrief() {
  const [role, setRole] = useState<TreasuryRoleId>("liquidity-manager");
  const [query, setQuery] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<SavedBriefing | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const { state, apply } = useWorkspaceState("shared", INITIAL_STATE);

  useEffect(() => {
    const stored = readStoredRole();
    if (stored) setRole(stored);
  }, []);

  const brief = BRIEFS[role];
  const savedBriefings = state.briefings ?? [];

  const generateBriefing = async () => {
    const trimmed = query.trim();
    if (!trimmed) {
      setError("Enter a question for the co-pilot.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setSaveState("idle");
    try {
      const response = await fetch(`${env.NEXT_PUBLIC_SERVER_URL}/api/copilot/briefing`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmed }),
      });
      const data = (await response.json().catch(() => null)) as
        | CopilotBriefingResponse
        | { message?: string; code?: string }
        | null;
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            "Sign in with a Neon Auth role account to generate a live briefing.",
          );
        }
        const message =
          data && "message" in data && typeof data.message === "string" && data.message
            ? data.message
            : "The co-pilot could not create a briefing.";
        throw new Error(message);
      }
      if (!data || !("briefing" in data)) {
        throw new Error("The co-pilot returned an empty answer.");
      }

      const savedAt = new Date().toISOString();
      const next: SavedBriefing = {
        briefingId: data.briefing_id,
        query: trimmed,
        briefing: data.briefing,
        citations: data.citations.map((citation) => ({
          sopId: citation.sop_id,
          title: citation.title,
          excerpt: citation.excerpt,
          similarity: citation.similarity,
          source: citation.source,
        })),
        numericVerification: {
          passed: data.numeric_verification.passed,
          verifiedNumbers: data.numeric_verification.verified_numbers,
          ungroundedNumbers: data.numeric_verification.ungrounded_numbers,
          policyAction: data.numeric_verification.policy_action,
        },
        modelName: data.model_name,
        guardrailPassed: data.guardrail_passed,
        latencyMs: data.latency_ms,
        savedAt,
        savedBy: "",
      };
      setCurrent(next);

      setSaveState("saving");
      const result = await apply("briefings.save", {
        briefing_id: data.briefing_id,
        query: trimmed,
        briefing: data.briefing,
        citations: data.citations,
        numeric_verification: data.numeric_verification,
        model_name: data.model_name,
        guardrail_passed: data.guardrail_passed,
        latency_ms: data.latency_ms,
        saved_at: savedAt,
      });
      if (result.ok) {
        setSaveState("saved");
        toast.success("Briefing saved to the workspace", {
          description: "The briefing, citations, and guardrail result are stored in the shared workspace.",
        });
      } else {
        setSaveState("error");
        toast.error(result.error);
      }
    } catch (caught) {
      setCurrent(null);
      setError(
        caught instanceof Error ? caught.message : "The co-pilot could not create a briefing.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-white/80 bg-white/75 p-5 shadow-lg shadow-sky-100/50 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <BrainCircuit className="h-4 w-4 text-sky-600" />
          <h2 className="text-sm font-semibold text-slate-900">{brief.title}</h2>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">{brief.summary}</p>
        <ul className="mt-3 space-y-1.5">
          {brief.actions.map((action) => (
            <li
              key={action}
              className="rounded-lg border border-sky-100 bg-sky-50/70 px-3 py-2 text-xs text-slate-700"
            >
              {action}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-white/80 bg-white/75 p-5 shadow-lg shadow-sky-100/50 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <BrainCircuit className="h-4 w-4 text-sky-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Ask the Guardrailed SOP Co-Pilot
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Answers are drafts. They cite SOP documents and pass a numeric grounding check
          before the co-pilot saves them.
        </p>
        <label
          htmlFor="copilot-query"
          className="mt-4 block text-xs font-medium text-slate-700"
        >
          Your question
        </label>
        <textarea
          id="copilot-query"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          rows={3}
          placeholder="For example: What should treasury ops do when the intraday liquidity buffer is breached?"
          className="mt-1.5 w-full rounded-lg border border-sky-100 bg-white/80 p-3 text-xs leading-relaxed text-slate-700 outline-none focus:border-sky-300"
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              void generateBriefing();
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-gradient-to-r from-sky-500 to-pink-500 px-3 py-1.5 text-[11px] font-medium text-white shadow-md shadow-pink-200/60 hover:from-sky-400 hover:to-pink-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            {submitting ? "Generating..." : "Generate briefing"}
          </button>
          {saveState === "saving" && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Loader2 className="h-3 w-3 animate-spin" />
              Saving to the workspace...
            </span>
          )}
          {saveState === "saved" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              Saved to the workspace
            </span>
          )}
          {saveState === "error" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600">
              <ShieldAlert className="h-3 w-3" />
              Not saved to the workspace
            </span>
          )}
        </div>
        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </p>
        )}

        {current && (
          <div className="mt-5 space-y-4 border-t border-sky-100 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                  current.guardrailPassed
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {current.guardrailPassed ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                {current.guardrailPassed
                  ? "Guardrail passed: numeric grounding verified"
                  : "Guardrail blocked: ungrounded numbers found"}
              </span>
              <span className="rounded-md border border-sky-100 bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-sky-700">
                model: {current.modelName}
              </span>
              <span className="rounded-md border border-sky-100 bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-sky-700">
                {current.latencyMs} ms
              </span>
              <span className="rounded-md border border-sky-100 bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-slate-500">
                {current.briefingId}
              </span>
            </div>

            <div className="grid gap-2 text-[11px] text-slate-600 sm:grid-cols-3">
              <div className="rounded-lg border border-sky-100 bg-white/70 p-2">
                <p className="font-medium text-slate-700">Verified numbers</p>
                <p className="mt-0.5 font-mono">
                  {formatNumbers(current.numericVerification.verifiedNumbers)}
                </p>
              </div>
              <div className="rounded-lg border border-sky-100 bg-white/70 p-2">
                <p className="font-medium text-slate-700">Ungrounded numbers</p>
                <p className="mt-0.5 font-mono">
                  {formatNumbers(current.numericVerification.ungroundedNumbers)}
                </p>
              </div>
              <div className="rounded-lg border border-sky-100 bg-white/70 p-2">
                <p className="font-medium text-slate-700">Policy action</p>
                <p className="mt-0.5 font-mono">
                  {current.numericVerification.policyAction}
                </p>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-900">Draft briefing</h3>
              <p className="mt-1.5 whitespace-pre-wrap rounded-lg border border-sky-100 bg-white/80 p-3 text-xs leading-relaxed text-slate-700">
                {current.briefing}
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-900">
                Citations ({current.citations.length})
              </h3>
              {current.citations.length === 0 ? (
                <p className="mt-1.5 text-xs text-slate-500">No SOP citations were found.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {current.citations.map((citation) => (
                    <li
                      key={citation.sopId}
                      className="rounded-lg border border-sky-100 bg-white/70 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          [{citation.sopId}] {citation.title}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md border border-sky-100 bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-sky-700">
                            {citation.source}
                          </span>
                          <span className="rounded-md border border-sky-100 bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                            similarity {citation.similarity.toFixed(4)}
                          </span>
                        </span>
                      </div>
                      <p className="mt-1 text-slate-700">{citation.excerpt}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-white/80 bg-white/75 p-5 shadow-lg shadow-sky-100/50 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-sky-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Saved Briefings in the Shared Workspace
          </h2>
        </div>
        {savedBriefings.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            No saved briefings yet. Generate a briefing above to store it here.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {savedBriefings.map((saved) => (
              <li key={saved.briefingId}>
                <button
                  type="button"
                  onClick={() => {
                    setCurrent(saved);
                    setQuery(saved.query);
                    setError(null);
                    setSaveState("saved");
                  }}
                  className="w-full rounded-lg border border-sky-100 bg-white/70 p-3 text-left text-xs transition-colors hover:bg-sky-50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{saved.query}</span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        saved.guardrailPassed
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-rose-200 bg-rose-50 text-rose-700"
                      }`}
                    >
                      {saved.guardrailPassed ? "Guardrail passed" : "Guardrail blocked"}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    {saved.citations.length} citations · {saved.modelName} ·{" "}
                    {formatSavedAt(saved.savedAt)}
                    {saved.savedBy ? ` · ${saved.savedBy}` : ""}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
