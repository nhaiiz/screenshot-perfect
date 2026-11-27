# VNVH — Market Validation Analytics Runbook (Track A02)

Tài liệu đặc tả và vận hành đo lường sản phẩm bằng PostHog cho giai đoạn Market Validation (sử dụng chung **1 PostHog Project ID `760712`**, phân tách Staging và Production qua thuộc tính `environment`).

## 1. Cấu hình PostHog & Biến môi trường Build-time

- **Project ID:** `760712` (`https://us.i.posthog.com`), chỉ dùng Project Client API Key (`phc_*`). Tuyệt đối không đưa Personal API Key (`phx_*`) vào frontend.
- **Biến môi trường Vite cần truyền lúc `npm run build`:**
  - **Staging:** `VITE_ANALYTICS_ENV=staging`, `VITE_POSTHOG_KEY=<phc_*>`, `VITE_POSTHOG_HOST=https://us.i.posthog.com`.
  - **Production (tương lai):** `VITE_ANALYTICS_ENV=production`, `VITE_POSTHOG_KEY=<phc_*>`, `VITE_POSTHOG_HOST=https://us.i.posthog.com`.
- **Phát hiện & cấu hình build-time:** `.github/workflows/deploy-staging.yml` truyền `VITE_ANALYTICS_ENV=staging`, `VITE_POSTHOG_HOST=https://us.i.posthog.com`, và `VITE_POSTHOG_KEY=${{ secrets.VITE_POSTHOG_KEY }}` vào đúng bước `npm run build` (kèm chốt chặn từ chối `phx_*` Personal API Key). `.github/workflows/ci.yml` cố ý **không** truyền `VITE_POSTHOG_KEY` để các bài test CI/Playwright không bao giờ gửi dữ liệu lên PostHog. Nếu chưa cấu hình Repository Secret `VITE_POSTHOG_KEY`, hệ thống tự động fail-closed (tắt tracking an toàn).
- **Loại trừ traffic tự động & local:** `initPostHog()` và `trackAnalyticsEvent()` tự động chặn mọi sự kiện khi `env === "development"`, `navigator.webdriver === true` (Playwright/Selenium), hoặc host `127.0.0.1` / `localhost` (ngoài Vitest).

## 2. Quyền riêng tư & Consent

- Zero-tracking trước khi người dùng bấm **"Đồng ý"** (`ConsentBanner`).
- `person_profiles: "never"`, `autocapture: false`, `disable_session_recording: true`, `$geoip_disable: true`, không dùng `identify()`.
- Chặn hoàn toàn route nhạy cảm (`/admin`, `/store`, `/reserve`, `/my-reservations`, `/operations`, `/api`, `/pickup`) và xóa `$ip`, `$current_url`, `$referrer`, URL chứa UUID nhạy cảm trong `before_send`.
- `bag_id` và `store_id` bắt buộc khớp định dạng định danh chuẩn (`^[a-zA-Z0-9_-]{1,64}$`), không bao giờ gửi tên quán hay PII.
- Lưu ý: Số liệu Retention/Returning visitors dùng `distinct_id` ẩn danh trên trình duyệt/thiết bị sau khi cấp consent (chỉ là ước lượng theo thiết bị, không phải định danh cá nhân duy nhất).

## 3. Từ điển Event (9 Event cũ + 5 Event mới)

| Event | Trạng thái | Vị trí kích hoạt | Thuộc tính cho phép (ngoài metadata chuẩn) |
|---|---|---|---|
| `$pageview` | Cũ (giữ nguyên) | `AnalyticsTracker` trên route công khai | `page_path` |
| `explore_open` | Cũ (giữ nguyên) | `AnalyticsTracker` khi mở `/explore` | `page_path` |
| `filter_applied` | Cũ (giữ nguyên) | `Marketplace` khi đổi category / sort | `filter_type`, `filter_value` |
| `reminder_click` | Đã sửa | `DinnerFlipClock` khi bấm mở modal nhắc lịch | `placement`, `clock_mode`, `store_id` (UUID hoặc bỏ qua) |
| `bag_view` | Cũ (giữ nguyên) | `ProductDetail` sau khi tải xong dữ liệu máy chủ | `bag_id`, `store_id`, `category`, `availability` |
| `reserve_click` | Cũ (giữ nguyên) | `ProductDetail` khi bấm CTA đặt giữ | `bag_id`, `store_id`, `placement`, `category` |
| `reservation_confirmed` | Cũ (chờ backend ON) | `ReservationFlow` chỉ khi backend trả `status === "confirmed"` | `bag_id`, `store_id`, `quantity` |
| `reservation_cancelled` | Cũ (chờ backend ON) | `ReservationFlow` chỉ khi hủy thành công trên backend | `bag_id`, `store_id` |
| `interest_signup` | Cũ (giữ nguyên) | Hợp đồng khai báo chờ luồng tương ứng | `bag_id`, `store_id`, `signup_surface` |
| `explore_cta_click` | **Mới (A02)** | Header (`header`), Hero (`hero`), FlipClock (`flip_clock`), Back từ Detail (`detail_back`) | `entry_point` |
| `store_select` | **Mới (A02)** | `BehindTheDinner` (`behind_the_dinner`), `DinnerFlipClock` (`timetable`), `Marketplace` filter (`explore_filter`) | `store_id`, `entry_point` |
| `roulette_spin` | **Mới (A02)** | `Marketplace.handleRoulette` sau khi chọn xong túi | `bag_id`, `store_id`, `category` |
| `bag_section_toggle` | **Mới (A02)** | `ProductDetail.toggleSection` khi mở accordion | `bag_id`, `store_id`, `section_name` (`story`/`pickup`/`allergens`/`policy`) |
| `bag_card_click` | **Mới (A02)** | Click card ở `explore_grid`, `explore_index`, `dinner_edition`, `timetable` | `bag_id`, `store_id`, `category`, `entry_point` |

*Metadata chuẩn đính kèm mọi event:* `page_path`, `environment`, `device_type`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` (nếu có), `$geoip_disable: true`.

## 4. Event Backend bị hoãn (Deferred — chưa triển khai)
- `pickup_verified`, `pickup_completed`, `reconciliation_completed` — yêu cầu tích hợp backend xác thực quầy/đối soát; không giả lập ở client.

## 5. Hướng dẫn 4 PostHog Dashboards (Project `760712`)
Luôn thêm bộ lọc `environment = staging` (kiểm chứng người thật trên Staging) hoặc `environment = production` (dữ liệu thương mại):
1. **Dashboard 01 — Acquisition & Traffic:** Trends của `$pageview` (Unique users, Total, Sessions) chia theo `device_type`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`.
2. **Dashboard 02 — Customer Conversion:**
   - Primary Funnel: `$pageview (page_path = /)` → `explore_open` → `bag_view` → `reserve_click` → `reservation_confirmed` *(lưu ý: không báo cáo conversion đặt túi khi `BFF_RESERVATIONS_ENABLED=false`)*.
   - Secondary Funnel: `explore_cta_click` → `explore_open` → `bag_card_click` → `bag_view`.
   - Direct/Roulette Funnel: `roulette_spin` (hoặc `$pageview /bags/$id`) → `bag_view` → `reserve_click`.
3. **Dashboard 03 — Product & Store Engagement:** Breakdown theo `bag_id` / `store_id` cho `bag_view`, `bag_card_click`, `store_select`, `reserve_click`, `filter_applied`, `roulette_spin`, `reminder_click`, `bag_section_toggle`.
4. **Dashboard 04 — Retention & Return Visits:** Retention insight dựa trên `$pageview` / `explore_open` theo anonymous `distinct_id` (chỉ tính người dùng đã cấp consent).

## 6. Ví dụ UTM Campaign & Checklist kiểm tra Live
- Ví dụ link Poster QR: `https://staging.vuangonvuahoi.id.vn/?utm_source=qr_poster&utm_medium=offline&utm_campaign=quan1_dinner&utm_content=standee_a`
- Checklist kiểm tra sau khi cấp `VITE_POSTHOG_KEY` lúc build:
  1. Mở Staging ở tab ẩn danh: kiểm tra `window.__cbtAnalytics.getEvents()` rỗng trước khi bấm `"Đồng ý"`.
  2. Bấm `"Đồng ý"`, lướt Landing → bấm `"Khám phá túi"` → chọn quán → quay Roulette → mở túi → mở accordion: kiểm tra các event xuất hiện trong PostHog Live Events với `environment = "staging"` và không có PII.
