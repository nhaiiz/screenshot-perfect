import { createFileRoute } from "@tanstack/react-router";
import { AdminWorkspace } from "@/components/marketplace-lite/admin-workspace";

export const Route = createFileRoute("/_admin/admin")({
  head: () => ({
    meta: [
      { title: "Cổng Quản Trị Vận Hành — Vừa Ngon Vừa Hời" },
      { name: "description", content: "Trung tâm điều hành và quản trị cứu bữa tối." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminWorkspace,
});
