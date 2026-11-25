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
import { useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { AnalyticsTracker } from "@/components/analytics/analytics-tracker";
import { ConsentBanner } from "@/components/analytics/consent-banner";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F7F1E5] px-6 py-16 text-[#173F35]">
      <div className="w-full max-w-md rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] p-8 text-center shadow-[0_8px_30px_-12px_rgba(23,63,53,0.1)]">
        <p className="text-[13px] font-semibold tracking-wider text-[#4E645B] uppercase">
          Vừa Ngon Vừa Hời · 404
        </p>
        <h1 className="mt-3 font-serif text-3xl font-normal text-[#173F35]">
          Trang này không tồn tại
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#4E645B]">
          Đường dẫn bạn vừa mở không còn hiệu lực hoặc đã được chuyển sang khu vực khác.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            to="/explore"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#173F35] px-5 py-2.5 text-[15px] font-medium text-[#F7F1E5] transition-colors hover:bg-[#102D25] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
          >
            Xem thực đơn hôm nay
          </Link>
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#173F35]/25 px-5 py-2.5 text-[15px] font-medium text-[#173F35] transition-colors hover:bg-[#173F35]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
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
    <main className="flex min-h-screen items-center justify-center bg-[#F7F1E5] px-6 py-16 text-[#173F35]">
      <div className="w-full max-w-md rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] p-8 text-center shadow-[0_8px_30px_-12px_rgba(23,63,53,0.1)]">
        <p className="text-[13px] font-semibold tracking-wider text-[#DF5A2E] uppercase">
          Gián đoạn tạm thời
        </p>
        <h1 className="mt-3 font-serif text-3xl font-normal text-[#173F35]">
          Chưa tải được trang này
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#4E645B]">
          Hệ thống gặp sự cố khi hiển thị nội dung. Bạn có thể tải lại trang hoặc quay về trang chủ.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#173F35] px-5 py-2.5 text-[15px] font-medium text-[#F7F1E5] transition-colors hover:bg-[#102D25] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
          >
            Tải lại trang
          </button>
          <a
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#173F35]/25 px-5 py-2.5 text-[15px] font-medium text-[#173F35] transition-colors hover:bg-[#173F35]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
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
        href: "https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800;900&family=Playfair+Display:ital,wght@0,600;0,700;0,800;1,600;1,700&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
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
      <Toaster />
    </QueryClientProvider>
  );
}
