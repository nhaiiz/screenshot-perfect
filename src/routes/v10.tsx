import { createFileRoute } from "@tanstack/react-router";
import { DinnerEdition } from "@/components/marketplace-lite/dinner-edition/dinner-edition";

const title = "The Dinner Edition — Bản tin những bữa tối chưa khép lại | Vừa Ngon Vừa Hời";
const description = "Ấn bản ẩm thực đương đại Vừa Ngon Vừa Hời: Nhịp điệu giờ vàng, thực đơn tuyển chọn, và hành trình giải cứu bữa tối ngon lành tại TP.HCM.";

export const Route = createFileRoute("/v10")({
  validateSearch: (search: Record<string, unknown>): { bag?: string | undefined } => {
    const bagParam = search["bag"];
    return {
      bag: typeof bagParam === "string" ? bagParam : undefined,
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
  component: DinnerEdition,
});
