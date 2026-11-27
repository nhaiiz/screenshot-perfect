import { createFileRoute } from "@tanstack/react-router";
import { Marketplace } from "@/components/marketplace-lite/marketplace";

const title = "Túi ngon hôm nay — Vừa Ngon Vừa Hời";
const description = "Xem danh mục túi cơm, bánh và món chay cuối ngày ở TP. Hồ Chí Minh.";

export const Route = createFileRoute("/")({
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
  component: function IndexRoute() {
    return <Marketplace embeddedDinnerEdition={true} />;
  },
});
