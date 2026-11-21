import { createFileRoute } from "@tanstack/react-router";
import { ReservationFlow } from "@/components/marketplace-lite/reservation-flow";
import { mockMarketplace } from "@/lib/marketplace/mock-service";
import { catalog } from "@/lib/marketplace/catalog";

export const Route = createFileRoute("/reserve/$id")({
  head: ({ params }) => {
    const bag =
      mockMarketplace.getBagById(params.id) ||
      catalog.find((c) => c.id === params.id) ||
      mockMarketplace.getBags()[0];

    const title = bag ? `Giữ túi: ${bag.title} — Cứu Bữa Tối` : "Giữ túi cứu bữa — Cứu Bữa Tối";
    const description = "Quy trình giữ phần ăn cứu bữa nhanh chóng, an toàn và tiện lợi.";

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
