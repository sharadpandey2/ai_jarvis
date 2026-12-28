"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  FlaskConical,
  Landmark,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { ROLE_ICONS } from "@/components/role-login-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TREASURY_ROLES,
  getWorkspaceRouteForRole,
  persistSelectedRole,
  setAdminMode,
  type TreasuryRoleId,
  type WorkspaceId,
} from "@/lib/role-access";
import { setSandboxMode } from "@/lib/role-access";

const WORKSPACE_IDS: WorkspaceId[] = [
  "liquidity",
  "reconciliation",
  "settlements",
  "risk",
];

const WORKSPACE_ROLE: Record<WorkspaceId, TreasuryRoleId> = {
  liquidity: "liquidity-manager",
  reconciliation: "recon-analyst",
  settlements: "settlements-specialist",
  risk: "risk-controller",
};

const WORKSPACE_LABEL: Record<WorkspaceId, string> = {
  liquidity: "Liquidity",
  reconciliation: "Reconciliation",
  settlements: "Settlements",
  risk: "Risk",
};

interface AccessAccount {
  email: string;
  name: string;
  workspaces: WorkspaceId[];
  updatedAt: string;
}

export default function AdminPanel({ sandbox }: { sandbox: boolean }) {
  const router = useRouter();
  const [accounts, setAccounts] = useState<AccessAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingEmail, setSavingEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newWorkspaces, setNewWorkspaces] = useState<WorkspaceId[]>([]);
  const [adding, setAdding] = useState(false);

  const loadAccounts = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch("/api/admin/access", { cache: "no-store" });
      const data = (await response.json()) as {
        accounts?: AccessAccount[];
        error?: string;
      };
      if (!response.ok) {
        setError(data.error ?? "Could not load workspace access.");
        return;
      }
      setAccounts(data.accounts ?? []);
    } catch {
      setError("Could not load workspace access.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const openWorkspace = (workspace: WorkspaceId) => {
    const role = WORKSPACE_ROLE[workspace];
    persistSelectedRole(role);
    if (sandbox) {
      setSandboxMode(true);
      setAdminMode(false);
    }
    router.push(getWorkspaceRouteForRole(role));
  };

  const toggleAccountWorkspace = async (
    account: AccessAccount,
    workspace: WorkspaceId,
  ) => {
    const nextWorkspaces = account.workspaces.includes(workspace)
      ? account.workspaces.filter((entry) => entry !== workspace)
      : [...account.workspaces, workspace];
    setSavingEmail(account.email);
    try {
      const response = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: account.email,
          name: account.name,
          workspaces: nextWorkspaces,
        }),
      });
      const data = (await response.json()) as {
        accounts?: AccessAccount[];
        error?: string;
      };
      if (!response.ok) {
        toast.error(data.error ?? "Could not update workspace access.");
        return;
      }
      setAccounts(data.accounts ?? []);
      toast.success(
        nextWorkspaces.includes(workspace)
          ? `${WORKSPACE_LABEL[workspace]} access granted to ${account.email}`
          : `${WORKSPACE_LABEL[workspace]} access removed from ${account.email}`,
      );
    } catch {
      toast.error("Could not update workspace access.");
    } finally {
      setSavingEmail(null);
    }
  };

  const deleteAccount = async (email: string) => {
    setSavingEmail(email);
    try {
      const response = await fetch(
        `/api/admin/access?email=${encodeURIComponent(email)}`,
        { method: "DELETE" },
      );
      const data = (await response.json()) as {
        accounts?: AccessAccount[];
        error?: string;
      };
      if (!response.ok) {
        toast.error(data.error ?? "Could not remove the account.");
        return;
      }
      setAccounts(data.accounts ?? []);
      toast.success(`${email} removed from access list.`);
    } catch {
      toast.error("Could not remove the account.");
    } finally {
      setSavingEmail(null);
    }
  };

  const toggleNewWorkspace = (workspace: WorkspaceId) => {
    setNewWorkspaces((current) =>
      current.includes(workspace)
        ? current.filter((entry) => entry !== workspace)
        : [...current, workspace],
    );
  };

  const addAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    const email = newEmail.trim().toLowerCase();
    if (!email.includes("@")) {
      toast.error("Enter a valid email address.");
      return;
    }
    setAdding(true);
    try {
      const response = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          name: newName.trim(),
          workspaces: newWorkspaces,
        }),
      });
      const data = (await response.json()) as {
        accounts?: AccessAccount[];
        error?: string;
      };
      if (!response.ok) {
        toast.error(data.error ?? "Could not add the account.");
        return;
      }
      setAccounts(data.accounts ?? []);
      setNewEmail("");
      setNewName("");
      setNewWorkspaces([]);
      toast.success(`Access saved for ${email}.`);
    } catch {
      toast.error("Could not add the account.");
    } finally {
      setAdding(false);
    }
  };

  const workspaces = WORKSPACE_IDS.map((workspace) => ({
    id: workspace,
    role: TREASURY_ROLES[WORKSPACE_ROLE[workspace]],
    Icon: ROLE_ICONS[WORKSPACE_ROLE[workspace]],
  }));

  return (
    <main className="relative min-h-screen overflow-hidden bg-gradient-to-b from-sky-50 via-white to-pink-50 text-slate-900">
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[520px] w-[860px] -translate-x-1/2 rounded-full bg-sky-300/35 blur-[140px]" />
        <div className="absolute top-1/2 -right-40 h-[420px] w-[420px] rounded-full bg-pink-300/35 blur-[120px]" />
      </div>

      <header className="sticky top-0 z-30 border-b border-sky-100/80 bg-white/75 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-pink-400 text-white shadow-lg shadow-sky-200">
              <Landmark className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <p className="text-sm font-semibold tracking-tight text-slate-900">
                VIRTUS AI
              </p>
              <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-500">
                Admin Control Panel
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {sandbox && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
                <FlaskConical className="h-3 w-3" />
                Sandbox Admin
              </span>
            )}
            <Link
              href={"/" as Route}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-100 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-sky-200 hover:text-sky-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to home
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-8 px-5 py-8 sm:px-8">
        <section className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white/70 px-3 py-1 text-xs font-medium text-sky-700 shadow-sm shadow-sky-100">
            <Settings className="h-3.5 w-3.5" />
            Administrator
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Control all four workspaces
          </h1>
          <p className="max-w-2xl text-sm text-slate-600">
            Open any workspace, and grant or remove workspace access for each
            account.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-sky-500" />
            Workspaces
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {workspaces.map(({ id, role, Icon }) => (
              <div
                key={id}
                className="flex flex-col justify-between rounded-2xl border border-white/80 bg-white/80 p-5 shadow-lg shadow-sky-100/50 backdrop-blur-sm"
              >
                <div>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-100 bg-white text-sky-600 shadow-sm">
                    <Icon className="h-4 w-4" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-slate-900">
                    {role.workspaceTitle}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{role.label}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4 h-9 w-full gap-2 border-sky-200 bg-sky-50 text-xs font-medium text-sky-700 hover:bg-sky-100"
                  onClick={() => openWorkspace(id)}
                >
                  Open workspace
                </Button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/80 bg-white/80 p-5 shadow-lg shadow-sky-100/50 backdrop-blur-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Users className="h-4 w-4 text-sky-500" />
                Account workspace access
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Turn a workspace on or off for each account.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 border-sky-200 text-xs text-slate-600"
              onClick={() => void loadAccounts()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>

          {error && (
            <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          <div className="mt-5 overflow-x-auto">
            {loading ? (
              <p className="py-6 text-sm text-slate-500">Loading accounts...</p>
            ) : accounts.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">
                No accounts yet. Add an account below to grant access.
              </p>
            ) : (
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-sky-100 text-slate-500">
                    <th className="py-2 pr-4 font-medium">Account</th>
                    {WORKSPACE_IDS.map((workspace) => (
                      <th
                        key={workspace}
                        className="px-2 py-2 text-center font-medium"
                      >
                        {WORKSPACE_LABEL[workspace]}
                      </th>
                    ))}
                    <th className="py-2 pl-4 text-right font-medium">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sky-100/70">
                  {accounts.map((account) => (
                    <tr key={account.email} className="hover:bg-sky-50/60">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-900">
                          {account.name || account.email}
                        </p>
                        <p className="text-[11px] text-slate-500">{account.email}</p>
                      </td>
                      {WORKSPACE_IDS.map((workspace) => {
                        const granted = account.workspaces.includes(workspace);
                        return (
                          <td key={workspace} className="px-2 py-3 text-center">
                            <button
                              type="button"
                              aria-pressed={granted}
                              aria-label={`${WORKSPACE_LABEL[workspace]} access for ${account.email}`}
                              disabled={savingEmail === account.email}
                              onClick={() =>
                                void toggleAccountWorkspace(account, workspace)
                              }
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition disabled:opacity-50 ${
                                granted
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  : "border-slate-200 bg-slate-50 text-slate-400 hover:bg-slate-100"
                              }`}
                            >
                              {granted ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              )}
                            </button>
                          </td>
                        );
                      })}
                      <td className="py-3 pl-4 text-right">
                        <button
                          type="button"
                          aria-label={`Remove ${account.email}`}
                          disabled={savingEmail === account.email}
                          onClick={() => void deleteAccount(account.email)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-600 transition hover:bg-rose-100 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <form
            onSubmit={(event) => void addAccount(event)}
            className="mt-6 rounded-xl border border-sky-100 bg-sky-50/50 p-4"
          >
            <p className="text-xs font-semibold text-slate-900">
              Add or update an account
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-new-email"
                  className="text-xs font-medium text-slate-600"
                >
                  Email
                </label>
                <Input
                  id="admin-new-email"
                  type="email"
                  placeholder="analyst@treasury.corp"
                  value={newEmail}
                  onChange={(event) => setNewEmail(event.target.value)}
                  className="h-9 bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-new-name"
                  className="text-xs font-medium text-slate-600"
                >
                  Name
                </label>
                <Input
                  id="admin-new-name"
                  placeholder="Priya Sharma"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  className="h-9 bg-white"
                />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {WORKSPACE_IDS.map((workspace) => {
                const checked = newWorkspaces.includes(workspace);
                return (
                  <button
                    key={workspace}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => toggleNewWorkspace(workspace)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      checked
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-sky-200"
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                    {WORKSPACE_LABEL[workspace]}
                  </button>
                );
              })}
            </div>
            <Button
              type="submit"
              disabled={adding}
              className="mt-4 h-9 gap-2 bg-gradient-to-r from-sky-500 to-pink-500 text-xs font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              {adding ? "Saving..." : "Save access"}
            </Button>
          </form>
        </section>
      </div>
    </main>
  );
}
