import { createFileRoute } from "@tanstack/react-router";
import { ProductDetail } from "@/components/marketplace-lite/product-detail";

export const Route = createFileRoute("/bags/$id")({
  validateSearch: (search: Record<string, unknown>): { from?: string | undefined } => {
    const fromParam = search["from"];
    return {
      from: typeof fromParam === "string" ? fromParam : undefined,
    };
  },
  head: () => ({ meta: [
    { title: "Chi tiết túi — Vừa Ngon Vừa Hời" },
    { name: "description", content: "Thông tin phần ăn cuối ngày và lịch nhận tại cửa hàng." },
  ] }),
  component: function BagDetailRoute() {
    const { id } = Route.useParams();
    return <ProductDetail bagId={id} />;
  },
});
