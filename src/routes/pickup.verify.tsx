import { createFileRoute } from "@tanstack/react-router";
import { PickupVerifyComponent } from "@/components/marketplace-lite/pickup-verify";

export const Route = createFileRoute("/pickup/verify")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Xác minh Nhận Túi — Vừa Ngon Vừa Hời" },
      {
        name: "description",
        content: "Xác minh mã QR Dinner Ticket và Store PIN tại quầy quán ăn đối tác.",
      },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: PickupVerifyComponent,
});
