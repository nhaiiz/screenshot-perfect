import { createFileRoute } from "@tanstack/react-router";
import { AdminLogin } from "@/components/marketplace-lite/admin-login";

export const Route = createFileRoute("/admin/login")({
  head: () => ({
    meta: [
      { title: "Đăng nhập Quản trị — Vừa Ngon Vừa Hời" },
      { name: "description", content: "Cổng đăng nhập quản trị vận hành Vừa Ngon Vừa Hời." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminLogin,
});
