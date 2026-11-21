import { createFileRoute } from "@tanstack/react-router";
import { Marketplace } from "@/components/marketplace-lite/marketplace";

const title = "Túi ngon hôm nay — Cứu Bữa Tối";
const description = "Xem danh mục túi cơm, bánh và món chay cuối ngày ở TP. Hồ Chí Minh.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
    ],
  }),
  component: Marketplace,
});
