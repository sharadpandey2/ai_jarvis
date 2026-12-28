import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAuth } from "@/lib/auth/server";
import {
  ADMIN_MODE_STORAGE_KEY,
  SANDBOX_STORAGE_KEY,
  isAdminIdentity,
} from "@/lib/role-access";

interface SessionUser {
  email?: string | null;
  name?: string | null;
  role?: unknown;
}

export interface AdminGranted {
  email: string;
  name: string | null;
  sandbox: boolean;
}

/**
 * Admin access check. Sandbox needs both the sandbox cookie and the admin
 * mode cookie. Signed-in users need the admin role or an admin email.
 */
export async function resolveAdmin(): Promise<
  AdminGranted | { response: NextResponse }
> {
  const cookieStore = await cookies();

  if (cookieStore.get(SANDBOX_STORAGE_KEY)?.value === "1") {
    if (cookieStore.get(ADMIN_MODE_STORAGE_KEY)?.value === "1") {
      return { email: "admin@sandbox.local", name: "Sandbox Admin", sandbox: true };
    }
    return {
      response: NextResponse.json(
        { error: "Admin mode is required for this sandbox action." },
        { status: 403 },
      ),
    };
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
    return {
      response: NextResponse.json(
        { error: "Sign in with an admin account." },
        { status: 401 },
      ),
    };
  }

  if (!isAdminIdentity(user.email, user.role)) {
    return {
      response: NextResponse.json(
        { error: "This account is not an administrator." },
        { status: 403 },
      ),
    };
  }

  return { email: user.email, name: user.name ?? null, sandbox: false };
}
