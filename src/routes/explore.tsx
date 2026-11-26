import { createFileRoute } from "@tanstack/react-router";
import { Marketplace } from "@/components/marketplace-lite/marketplace";

const title = "Khám phá túi ngon — Vừa Ngon Vừa Hời";
const description = "Xem trực tiếp danh mục túi cơm, bánh và món chay cuối ngày ở TP. Hồ Chí Minh.";

export const Route = createFileRoute("/explore")({
  validateSearch: (
    search: Record<string, unknown>
  ): { bag?: string | undefined; store_id?: string | undefined } => {
    const bagParam = search["bag"];
    const storeIdParam = search["store_id"];
    return {
      bag: typeof bagParam === "string" ? bagParam : undefined,
      store_id: typeof storeIdParam === "string" ? storeIdParam : undefined,
    };
  },
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
    ],
  }),
  component: function ExploreRoute() {
    const { store_id } = Route.useSearch();
    return <Marketplace initialView="catalog" initialStoreId={store_id} />;
  },
});
