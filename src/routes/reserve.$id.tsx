import { createFileRoute } from "@tanstack/react-router";
import { ReservationFlow } from "@/components/marketplace-lite/reservation-flow";
import { mockMarketplace } from "@/lib/marketplace/mock-service";
import { catalog } from "@/lib/marketplace/catalog";
import { findCatalogItemByBagId, resolveBagUuid } from "@/lib/marketplace/interest-api";

export const Route = createFileRoute("/reserve/$id")({
  head: ({ params }) => {
    const bag =
      findCatalogItemByBagId(params.id) ||
      mockMarketplace.getBagById(params.id) ||
      catalog[0];

    const title = bag
      ? `Đăng ký quan tâm: ${bag.title} — Cứu Bữa Tối`
      : "Đăng ký quan tâm phần ăn — Cứu Bữa Tối";
    const description =
      "Đăng ký quan tâm phần ăn cứu bữa — Cứu Bữa Tối. Để lại thông tin liên hệ khi phần ăn được triển khai mở bán.";

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
      ],
    };
  },
  component: function ReserveRoute() {
    const { id } = Route.useParams();
    return <ReservationFlow bagId={id} />;
  },
});
