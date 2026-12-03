import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { AnalyticsTracker } from "@/components/analytics/analytics-tracker";
import { ConsentBanner } from "@/components/analytics/consent-banner";

const LazyDemoModeBanner =
  import.meta.env.VITE_DEMO_MODE === "true"
    ? lazy(() =>
        import("@/components/marketplace-lite/demo-mode-banner").then((m) => ({
          default: m.DemoModeBanner,
        }))
      )
    : null;

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FFFFFF] px-6 py-16 text-[#182420]">
      <div className="w-full max-w-md rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] p-8 text-center shadow-[0_8px_24px_-12px_rgba(24,36,32,0.08)]">
        <p className="inline-block rounded-full bg-[#FFF0E6] px-3 py-1 text-[12px] font-semibold tracking-wider text-[#C3441B] uppercase">
          Vừa Ngon Vừa Hời · 404
        </p>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-[-0.02em] text-[#182420]">
          Trang này không tồn tại
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#54625E]">
          Đường dẫn bạn vừa mở không còn hiệu lực hoặc đã được chuyển sang khu vực khác.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            to="/explore"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#C3441B] px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-[#A63612] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E55A2B]"
          >
            Xem thực đơn hôm nay
          </Link>
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#D4D8D6] bg-white px-5 py-2.5 text-[15px] font-semibold text-[#182420] transition-colors hover:bg-[#FFF0E6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E55A2B]"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    </main>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FFFFFF] px-6 py-16 text-[#182420]">
      <div className="w-full max-w-md rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] p-8 text-center shadow-[0_8px_24px_-12px_rgba(24,36,32,0.08)]">
        <p className="inline-block rounded-full bg-[#FFF0E6] px-3 py-1 text-[12px] font-semibold tracking-wider text-[#C3441B] uppercase">
          Gián đoạn tạm thời
        </p>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-[-0.02em] text-[#182420]">
          Chưa tải được trang này
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#54625E]">
          Hệ thống gặp sự cố khi hiển thị nội dung. Bạn có thể tải lại trang hoặc quay về trang chủ.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#C3441B] px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-[#A63612] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E55A2B]"
          >
            Tải lại trang
          </button>
          <a
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#D4D8D6] bg-white px-5 py-2.5 text-[15px] font-semibold text-[#182420] transition-colors hover:bg-[#FFF0E6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E55A2B]"
          >
            Về trang chủ
          </a>
        </div>
      </div>
    </main>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Vừa Ngon Vừa Hời" },
      {
        name: "description",
        content: "Thêm ngon, bớt lãng phí. Giải cứu những túi đồ ăn từ quán gần bạn.",
      },
      { property: "og:title", content: "Vừa Ngon Vừa Hời" },
      { property: "og:description", content: "Thêm ngon, bớt lãng phí." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", href: "/brand/icon-192.png", type: "image/png", sizes: "192x192" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <AnalyticsTracker />
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <ConsentBanner />
      {LazyDemoModeBanner && (
        <Suspense fallback={null}>
          <LazyDemoModeBanner />
        </Suspense>
      )}
      <Toaster />
    </QueryClientProvider>
  );
}
