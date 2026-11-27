# VNVH — Admin Analytics Lite (Track A03-FE)

Tài liệu thiết kế frontend và hợp đồng BFF đề xuất cho tab **Phân tích (`analytics`)** trong cổng Quản trị VNVH (`/_admin/admin`).

## 1. Kiến trúc UI & Danh sách Component

- **Điều hướng:** Thêm tab thứ 6 `Phân tích` (`id: "analytics"`) vào [admin-workspace.tsx](file:///c:/Users/hai/screenshot-perfect-a01/src/components/marketplace-lite/admin-workspace.tsx), bảo toàn nguyên 5 tab hiện có (`overview`, `stores`, `bags`, `reservations`, `verify_pickup`) và guard `/_admin` ([_admin.tsx](file:///c:/Users/hai/screenshot-perfect-a01/src/routes/_admin.tsx)).
- **Component chính:** [admin-analytics.tsx](file:///c:/Users/hai/screenshot-perfect-a01/src/components/marketplace-lite/admin-analytics.tsx) sử dụng hệ thống token VNVH (`#FFFFFF`, `#F7F8F7`, `#E8E8E8`, `#182420`, `#E55A2B`, `#C3441B`) và biểu đồ `ChartContainer` / `AreaChart` từ [chart.tsx](file:///c:/Users/hai/screenshot-perfect-a01/src/components/ui/chart.tsx).
- **Bộ lọc dùng chung:** Khoảng ngày (`today`, `7d`, `14d`, `30d` mặc định, `90d` theo `Asia/Ho_Chi_Minh`) + Môi trường (`all` mặc định, `staging`, `production`) + nút `Làm mới` thủ công (không polling) + nút mở PostHog Project `760712` (`https://us.posthog.com/project/760712`).

## 2. Hợp đồng Backend BFF đề xuất (`GET /api/v2/admin/analytics/overview`)

- **Request:** `GET /api/v2/admin/analytics/overview?range=30d&env=all` (chỉ chạy sau session Admin hợp lệ).
- **Schema:** Định nghĩa đầy đủ trong [admin-analytics-api.ts](file:///c:/Users/hai/screenshot-perfect-a01/src/lib/marketplace/admin-analytics-api.ts) gồm `meta` (`generatedAt`, `stale`, `cacheTtlSeconds: 300`, `reservationsEnabled`), `trafficOverview`, `trafficTrends`, `acquisition`, `conversion` (`customerFunnel`, `engagementFunnel`), `performance` (`topProducts`, `topStores`), `retention`, `featureEngagement`.
- **Trạng thái xử lý:** `loading`, `ready`, `empty`, `not_configured` (`404`/`501`, không gọi lặp lại tự động), `unavailable` (`502`/`503`), `unauthorized` (`401`/`403`), `error`, `stale`. Giá trị `null` hiển thị `—`, tuyệt đối không biến thành `0`.

## 3. Yêu cầu PostHog Insights & Credential phía Server

- **Credential phía server:** Chỉ cấu hình `POSTHOG_PERSONAL_API_KEY` (`phx_*`) làm **Cloudflare Worker Secret** cho BFF; tuyệt đối không đưa vào `VITE_*` hay client bundle.
- **Đề xuất tái sử dụng PostHog Project `760712`:**
  - Cần Product Owner cung cấp hoặc xác nhận các **Insight ID** (hoặc cho phép BFF chạy HogQL / Trends / Funnel API với cache 5 phút) cho: Traffic Overview & Trends, Acquisition & Devices, Customer Funnel (`explore_open -> bag_view -> reserve_click -> reservation_confirmed`), Product Engagement Funnel (`explore_cta_click -> bag_card_click -> bag_view`), Product/Store Rankings, Retention (anonymous `distinct_id`), và Feature Engagement.
- **Hướng dẫn tích hợp cho Codex (Backend Track A03-BE):**
  1. Thêm handler `GET /api/v2/admin/analytics/overview` sau middleware Admin trong `src/server/api-v2/`.
  2. Đọc `POSTHOG_PERSONAL_API_KEY` từ Worker env secret, query PostHog Project `760712` theo `range` và `env`, trả JSON khớp `AdminAnalyticsOverviewResponse` (không trả raw events hay PII).
  3. Bật cache 5 phút và trả `meta.stale = true` nếu dùng dữ liệu dự phòng khi PostHog chậm.
- **Giới hạn đã biết:** Các chỉ số Retention chỉ ước lượng theo anonymous `distinct_id` trên trình duyệt/thiết bị sau consent; không tính tỷ lệ chuyển đổi đặt chỗ khi `BFF_RESERVATIONS_ENABLED=false`.
