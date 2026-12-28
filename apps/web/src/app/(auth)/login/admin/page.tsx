import type { Metadata } from "next";
import AdminLoginView from "@/components/admin-login-view";

export const metadata: Metadata = {
  title: "Administrator Login",
};

export default function AdminLoginPage() {
  return <AdminLoginView />;
}
