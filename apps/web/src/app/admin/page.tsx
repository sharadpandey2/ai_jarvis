import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AdminPanel from "@/components/admin-panel";
import { getAuth } from "@/lib/auth/server";
import {
  ADMIN_MODE_STORAGE_KEY,
  SANDBOX_STORAGE_KEY,
  isAdminIdentity,
} from "@/lib/role-access";

export const dynamic = "force-dynamic";

interface SessionUser {
  email?: string | null;
  role?: unknown;
}

export default async function AdminPage() {
  const cookieStore = await cookies();
  const sandbox = cookieStore.get(SANDBOX_STORAGE_KEY)?.value === "1";
  const adminMode = cookieStore.get(ADMIN_MODE_STORAGE_KEY)?.value === "1";

  let signedInAdmin = false;
  if (!(sandbox && adminMode)) {
    try {
      const { data: session, error } = await getAuth().getSession();
      const user = !error ? (session?.user as SessionUser | undefined) : undefined;
      signedInAdmin = Boolean(
        user?.email && isAdminIdentity(user.email, user.role),
      );
    } catch {
      signedInAdmin = false;
    }
  }

  const allowed = (sandbox && adminMode) || signedInAdmin;
  if (!allowed) {
    redirect("/login/admin");
  }

  return <AdminPanel sandbox={sandbox && adminMode} />;
}
