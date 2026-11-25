import { createFileRoute } from "@tanstack/react-router";
import { MyReservations } from "@/components/marketplace-lite/my-reservations";

export const Route = createFileRoute("/my-reservations")({
  head: () => ({ meta: [
    { title: "Vé của tôi — Vừa Ngon Vừa Hời" },
    { name: "robots", content: "noindex, nofollow" },
    { name: "referrer", content: "no-referrer" },
  ] }),
  component: MyReservations,
});
