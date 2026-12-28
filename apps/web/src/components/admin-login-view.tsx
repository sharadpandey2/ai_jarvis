"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useForm } from "@tanstack/react-form";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  FlaskConical,
  Lock,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import z from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import {
  persistSelectedRole,
  readSandboxMode,
  setAdminMode,
  setSandboxMode,
} from "@/lib/role-access";

export default function AdminLoginView() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [sandbox, setSandbox] = useState(false);

  useEffect(() => {
    setSandbox(readSandboxMode());
  }, []);

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      try {
        await authClient.signIn.email(
          {
            email: value.email,
            password: value.password,
          },
          {
            onSuccess: () => {
              setAdminMode(false);
              setSandboxMode(false);
              toast.success("Administrator signed in", {
                description: "Opening the admin panel",
              });
              router.push("/admin" as Route);
            },
            onError: (error) => {
              toast.error(
                error.error.message || error.error.statusText || "Sign in failed",
              );
            },
          },
        );
      } catch {
        toast.error("Cannot reach the server", {
          description: "Check that the API server is running on port 3000.",
        });
      }
    },
    validators: {
      onSubmit: z.object({
        email: z.email("Invalid email address"),
        password: z.string().min(8, "Password must be at least 8 characters"),
      }),
    },
  });

  const openSandboxAdmin = () => {
    persistSelectedRole("liquidity-manager");
    setSandboxMode(true);
    setAdminMode(true);
    router.push("/admin" as Route);
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-gradient-to-b from-sky-50 via-white to-pink-50 text-slate-900">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[520px] w-[860px] -translate-x-1/2 rounded-full bg-sky-300/45 blur-[140px]" />
        <div className="absolute top-[320px] -right-40 h-[420px] w-[420px] rounded-full bg-pink-300/45 blur-[120px]" />
      </div>

      <div className="relative mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:px-8 lg:grid-cols-12 lg:items-start lg:py-14">
        <div className="space-y-6 lg:col-span-7">
          <Link
            href={"/login" as Route}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-sky-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All roles
          </Link>

          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white/70 px-3 py-1 text-xs font-medium text-sky-700 shadow-sm shadow-sky-100 backdrop-blur">
              <Settings className="h-3.5 w-3.5" />
              Workspace Administration
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Administrator{" "}
              <span className="bg-gradient-to-r from-sky-500 via-blue-400 to-pink-500 bg-clip-text text-transparent">
                Control Panel
              </span>
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Control all four treasury workspaces and decide which accounts can
              open each workspace.
            </p>
          </div>

          <div className="rounded-2xl border border-white/80 bg-white/75 p-5 text-sm text-slate-600 shadow-lg shadow-sky-100/50 backdrop-blur-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-500" />
              Admin capabilities
            </div>
            <ul className="mt-3 space-y-2">
              <li>Open and control all four workspaces.</li>
              <li>Grant or remove workspace access for each account.</li>
              <li>Add and remove managed accounts.</li>
            </ul>
          </div>
        </div>

        <div className="lg:col-span-5">
          <Card className="rounded-2xl border border-white/80 bg-white/80 text-slate-900 shadow-2xl shadow-sky-200/60 ring-0 backdrop-blur-xl">
            <CardContent className="space-y-5 p-6 sm:p-7">
              <p className="text-xs text-slate-600">
                Sign in with an administrator account. Accounts are created by
                your organisation.
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  form.handleSubmit();
                }}
                className="space-y-4"
              >
                <form.Field name="email">
                  {(field) => (
                    <div className="space-y-1.5">
                      <Label htmlFor={field.name}>Admin Email</Label>
                      <Input
                        id={field.name}
                        name={field.name}
                        type="email"
                        placeholder="admin@treasury.corp"
                        className="h-10 bg-background/70"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                      />
                      {field.state.meta.errors.map((error) => (
                        <p key={error?.message} className="text-xs text-destructive">
                          {error?.message}
                        </p>
                      ))}
                    </div>
                  )}
                </form.Field>

                <form.Field name="password">
                  {(field) => (
                    <div className="space-y-1.5">
                      <Label htmlFor={field.name}>Password</Label>
                      <div className="relative">
                        <Input
                          id={field.name}
                          name={field.name}
                          type={showPassword ? "text" : "password"}
                          placeholder="••••••••••••"
                          className="h-10 bg-background/70 pr-10"
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      {field.state.meta.errors.map((error) => (
                        <p key={error?.message} className="text-xs text-destructive">
                          {error?.message}
                        </p>
                      ))}
                    </div>
                  )}
                </form.Field>

                <form.Subscribe>
                  {(state) => (
                    <Button
                      type="submit"
                      className="h-10 w-full gap-2 shadow-sm"
                      disabled={!state.canSubmit || state.isSubmitting}
                    >
                      <Lock className="h-4 w-4" />
                      {state.isSubmitting
                        ? "Verifying Admin Credentials..."
                        : "Sign In as Administrator"}
                    </Button>
                  )}
                </form.Subscribe>
              </form>

              <div className="border-t border-sky-100 pt-4">
                <button
                  type="button"
                  onClick={openSandboxAdmin}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 transition hover:border-amber-300 hover:bg-amber-100"
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  {sandbox
                    ? "Continue to Admin Panel in Sandbox Mode"
                    : "Preview Admin Panel in Sandbox Mode"}
                </button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}
