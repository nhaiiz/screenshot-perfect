import { createFileRoute } from "@tanstack/react-router";
import { apiV2Entry } from "@/server/api-v2/entry";

export const Route = createFileRoute("/api/v2/$")({
  server: { handlers: { ANY: ({ request }) => apiV2Entry(request) } },
});
