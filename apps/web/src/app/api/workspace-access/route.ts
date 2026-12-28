import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAccessForEmail as readAccess } from "@Cash-Liquidity/db/workspace-access-store";
import { getAuth } from "@/lib/auth/server";
import {
  ADMIN_MODE_STORAGE_KEY,
  SANDBOX_STORAGE_KEY,
  TREASURY_ROLES,
  isAdminIdentity,
  resolveRoleFromEmail,
} from "@/lib/role-access";

export const dynamic = "force-dynamic";

const ALL_WORKSPACES = [
  "liquidity",
  "reconciliation",
  "settlements",
  "risk",
] as const;

interface SessionUser {
  email?: string | null;
  name?: string | null;
  role?: unknown;
}

export async function GET() {
  const cookieStore = await cookies();

  if (cookieStore.get(SANDBOX_STORAGE_KEY)?.value === "1") {
    return NextResponse.json(
      {
        email: "sandbox@treasury.local",
        name: "Sandbox Operator",
        sandbox: true,
        isAdmin: cookieStore.get(ADMIN_MODE_STORAGE_KEY)?.value === "1",
        workspaces: [...ALL_WORKSPACES],
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  let user: SessionUser | null = null;
  try {
    const { data: session, error } = await getAuth().getSession();
    if (!error && session?.user) {
      user = session.user as SessionUser;
    }
  } catch {
    user = null;
  }

  if (!user?.email) {
    return NextResponse.json(
      { error: "Sign in with a role account." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const isAdmin = isAdminIdentity(user.email, user.role);
  let workspaces: string[] = [];

  if (isAdmin) {
    workspaces = [...ALL_WORKSPACES];
  } else {
    let account = null;
    try {
      account = await readAccess(user.email);
    } catch {
      account = null;
    }
    if (account) {
      workspaces = account.workspaces;
    } else {
      const role = resolveRoleFromEmail(user.email);
      workspaces = [TREASURY_ROLES[role].workspace];
    }
  }

  return NextResponse.json(
    {
      email: user.email,
      name: user.name ?? null,
      sandbox: false,
      isAdmin,
      workspaces,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
