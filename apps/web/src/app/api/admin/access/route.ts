import { NextResponse } from "next/server";
import { z } from "zod";
import {
  deleteAccessAccount,
  listAccessAccounts,
  upsertAccessAccount,
} from "@Cash-Liquidity/db/workspace-access-store";
import { resolveAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

const workspaceSchema = z.enum([
  "liquidity",
  "reconciliation",
  "settlements",
  "risk",
]);

const accountSchema = z.object({
  email: z.email("Enter a valid email address"),
  name: z.string().max(120).optional().default(""),
  workspaces: z.array(workspaceSchema).default([]),
});

function databaseErrorResponse(error: unknown): NextResponse {
  console.error("[admin/access] database error", error);
  const message =
    error instanceof Error && error.message.includes("DATABASE_URL")
      ? "The shared database is not configured. Add DATABASE_URL to .env.local."
      : "Could not reach the access store. Try again.";
  return NextResponse.json({ error: message }, { status: 503 });
}

export async function GET() {
  const admin = await resolveAdmin();
  if ("response" in admin) return admin.response;

  try {
    const accounts = await listAccessAccounts();
    return NextResponse.json(
      { accounts },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const admin = await resolveAdmin();
  if ("response" in admin) return admin.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = accountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid access request" },
      { status: 400 },
    );
  }

  try {
    await upsertAccessAccount(parsed.data);
    const accounts = await listAccessAccounts();
    return NextResponse.json(
      { accounts },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  const admin = await resolveAdmin();
  if ("response" in admin) return admin.response;

  const email = new URL(request.url).searchParams.get("email");
  if (!email || !z.email().safeParse(email).success) {
    return NextResponse.json(
      { error: "Enter a valid email address" },
      { status: 400 },
    );
  }

  try {
    await deleteAccessAccount(email);
    const accounts = await listAccessAccounts();
    return NextResponse.json(
      { accounts },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return databaseErrorResponse(error);
  }
}
