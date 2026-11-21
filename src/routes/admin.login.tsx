import { createFileRoute } from "@tanstack/react-router";
import { AdminLogin } from "@/components/marketplace-lite/admin-login";

export const Route = createFileRoute("/admin/login")({
  head: () => ({
    meta: [
      { title: "Đăng nhập Quản trị — Cứu Bữa Tối" },
      { name: "description", content: "Cổng đăng nhập quản trị vận hành Cứu Bữa Tối." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminLogin,
});
