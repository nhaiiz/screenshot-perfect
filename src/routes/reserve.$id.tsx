import { createFileRoute } from "@tanstack/react-router";
import { ReservationFlow } from "@/components/marketplace-lite/reservation-flow";

export const Route = createFileRoute("/reserve/$id")({
  head: () => ({
    meta: [
      { title: "Giữ túi — Vừa Ngon Vừa Hời" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: function ReserveRoute() {
    const { id } = Route.useParams();
    return <ReservationFlow bagId={id} />;
  },
});
