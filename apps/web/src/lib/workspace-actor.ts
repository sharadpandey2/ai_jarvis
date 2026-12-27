import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAuth } from "@/lib/auth/server";
import {
  ROLE_STORAGE_KEY,
  SANDBOX_STORAGE_KEY,
  isValidRole,
  resolveRoleFromEmail,
  type TreasuryRoleId,
} from "@/lib/role-access";
import type { WorkspaceActor } from "@/lib/workspace-actions";

const DEMO_EMAILS: Record<TreasuryRoleId, string> = {
  "liquidity-manager": "demo.liquidity@example.com",
  "recon-analyst": "demo.recon@example.com",
  "settlements-specialist": "demo.settle@example.com",
  "risk-controller": "demo.risk@example.com",
};

const APPROVER_PREFIX: Record<TreasuryRoleId, string> = {
  "liquidity-manager": "APR-LIQ",
  "recon-analyst": "APR-REC",
  "settlements-specialist": "APR-OPS",
  "risk-controller": "APR-RISK",
};

const KNOWN_APPROVER_IDS: Record<string, string> = {
  "demo.liquidity@example.com": "APR-LIQ-001",
  "demo.recon@example.com": "APR-REC-001",
  "demo.settle@example.com": "APR-OPS-011",
  "demo.risk@example.com": "APR-RISK-004",
};

interface SessionUser {
  id?: string;
  email?: string | null;
  name?: string | null;
  role?: unknown;
}

function buildActor(
  role: TreasuryRoleId,
  email: string,
  name?: string | null,
): WorkspaceActor {
  const normalizedEmail = email.trim().toLowerCase();
  const approverId =
    KNOWN_APPROVER_IDS[normalizedEmail] ??
    `${APPROVER_PREFIX[role]}-${createHash("sha256")
      .update(normalizedEmail)
      .digest("hex")
      .slice(0, 4)
      .toUpperCase()}`;
  const label = name?.trim() || normalizedEmail;
  return {
    id: normalizedEmail,
    email: normalizedEmail,
    label,
    role,
    approverId,
  };
}

export interface WorkspaceAccessGranted {
  actor: WorkspaceActor;
  /** Neon Auth user ID for signed-in users. Null in sandbox mode. */
  userId: string | null;
}

export interface ResolveWorkspaceActorOptions {
  /** Role required for this resource. Null allows every valid role. */
  requiredRole: TreasuryRoleId | null;
  /** Human label used in error messages, for example "risk workspace". */
  label: string;
}

/**
 * Shared sandbox cookie and session check used by same-origin API routes.
 * Sandbox mode resolves a demo actor from the role cookie.
 * Signed-in mode requires a Neon Auth session.
 */
export async function resolveWorkspaceActor(
  options: ResolveWorkspaceActorOptions,
): Promise<WorkspaceAccessGranted | { response: NextResponse }> {
  const cookieStore = await cookies();
  const { requiredRole, label } = options;

  if (cookieStore.get(SANDBOX_STORAGE_KEY)?.value === "1") {
    const cookieRole = cookieStore.get(ROLE_STORAGE_KEY)?.value;
    if (!isValidRole(cookieRole)) {
      return {
        response: NextResponse.json(
          {
            error: `Sandbox role '${cookieRole ?? "none"}' cannot access the ${label}. Select a role first.`,
          },
          { status: 403 },
        ),
      };
    }
    if (requiredRole && cookieRole !== requiredRole) {
      return {
        response: NextResponse.json(
          {
            error: `Sandbox role '${cookieRole}' cannot access the ${label}. The ${requiredRole} role is required.`,
          },
          { status: 403 },
        ),
      };
    }
    const demoEmail = DEMO_EMAILS[cookieRole];
    return { actor: buildActor(cookieRole, demoEmail, demoEmail), userId: null };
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

  if (!user || !user.email) {
    return {
      response: NextResponse.json(
        { error: "Sign in with a role account to use the workspace API." },
        { status: 401 },
      ),
    };
  }

  const sessionRole =
    typeof user.role === "string" && isValidRole(user.role)
      ? user.role
      : resolveRoleFromEmail(user.email);

  if (requiredRole && sessionRole !== requiredRole) {
    return {
      response: NextResponse.json(
        {
          error: `Role '${sessionRole}' cannot access the ${label} API. The ${requiredRole} role is required.`,
        },
        { status: 403 },
      ),
    };
  }

  const userId = typeof user.id === "string" && user.id.length > 0 ? user.id : null;
  return { actor: buildActor(sessionRole, user.email, user.name), userId };
}
