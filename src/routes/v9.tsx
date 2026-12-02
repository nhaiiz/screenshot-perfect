import { createFileRoute, redirect } from "@tanstack/react-router";
import { V9PrototypeHub } from "@/components/marketplace-lite/prototypes-v9/v9-prototype-hub";

const title = "V9 Creative Concepts — Vừa Ngon Vừa Hời";
const description = "Trải nghiệm 3 concept sáng tạo tương tác ẩm thực V9: Bàn Ăn Tương Tác, Vũ Trụ Không Gian, và Chiến Dịch Đương Đại.";

export const Route = createFileRoute("/v9")({
  beforeLoad: () => {
    if (!import.meta.env.DEV && import.meta.env.MODE !== "test") {
      throw redirect({ to: "/explore" });
    }
  },
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
    ],
  }),
  component: V9PrototypeHub,
});
