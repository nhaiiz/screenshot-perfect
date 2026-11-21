import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_admin")({
  ssr: false,
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const isDev = import.meta.env.DEV;
      const isDevAuth = isDev && sessionStorage.getItem("cbt_admin_preview") === "true";
      const hasAdminUser = !!sessionStorage.getItem("cbt_admin_user");

      // In production builds, development preview tokens are strictly rejected.
      // Client-side localStorage / sessionStorage is never trusted as real authorization.
      // Backend database policies and HTTP-only session cookies enforce actual authorization.
      if (isDev) {
        if (!isDevAuth && !hasAdminUser) {
          throw redirect({ to: "/admin/login" });
        }
      } else {
        // Production mode: Dev Preview is completely disabled.
        // Requires real authenticated session from backend BFF (/api/v2/auth/login).
        if (!hasAdminUser) {
          throw redirect({ to: "/admin/login" });
        }
      }
    }
  },
  component: AdminGate,
});

function AdminGate() {
  return <Outlet />;
}
