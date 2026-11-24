import { createFileRoute } from "@tanstack/react-router";
import { ProductDetail } from "@/components/marketplace-lite/product-detail";
import { mockMarketplace } from "@/lib/marketplace/mock-service";
import { catalog } from "@/lib/marketplace/catalog";
import { findCatalogItemByBagId } from "@/lib/marketplace/interest-api";

export const Route = createFileRoute("/bags/$id")({
  validateSearch: (search: Record<string, unknown>): { from?: string | undefined } => {
    const fromParam = search["from"];
    return {
      from: typeof fromParam === "string" ? fromParam : undefined,
    };
  },
  head: ({ params }) => {
    const bag =
      findCatalogItemByBagId(params.id) ||
      mockMarketplace.getBagById(params.id) ||
      catalog.find((c) => c.id === params.id) ||
      mockMarketplace.getBags()[0];

    const title = bag ? `${bag.title} — Cứu Bữa Tối` : "Chi tiết túi cứu bữa — Cứu Bữa Tối";
    const bagPrice = bag ? ("rescuePrice" in bag ? bag.rescuePrice : bag.price) : 35000;
    const storeName = bag ? ("storeName" in bag ? bag.storeName : bag.store) : "Quán đối tác";
    const description = bag
      ? `Giải cứu ${bag.title} tại ${storeName} với giá chỉ ${bagPrice}đ.`
      : "Chi tiết phần ăn cứu bữa cuối ngày ở TP. Hồ Chí Minh.";

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
      ],
    };
  },
  component: function BagDetailRoute() {
    const { id } = Route.useParams();
    return <ProductDetail bagId={id} />;
  },
});
