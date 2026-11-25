import { createFileRoute } from "@tanstack/react-router";
import { Marketplace } from "@/components/marketplace-lite/marketplace";

const title = "Khám phá túi ngon — Vừa Ngon Vừa Hời";
const description = "Xem trực tiếp danh mục túi cơm, bánh và món chay cuối ngày ở TP. Hồ Chí Minh.";

export const Route = createFileRoute("/explore")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
    ],
  }),
  component: function ExploreRoute() {
    return <Marketplace initialView="catalog" />;
  },
});
