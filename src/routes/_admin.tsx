import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { hasAdminAccess } from "@/lib/marketplace/admin-auth";

export const Route = createFileRoute("/_admin")({
  ssr: false,
  beforeLoad: async ({ abortController }) => {
    if (typeof window === "undefined") return;
    const { signal } = abortController;
    const allowed = await hasAdminAccess(signal).catch(() => false);
    signal.throwIfAborted();
    if (!allowed) throw redirect({ to: "/admin/login" });
  },
  component: Outlet,
});
