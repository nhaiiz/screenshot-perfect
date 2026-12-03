# Vừa Ngon Vừa Hời (VNVH)

**Nền tảng kết nối bữa tối cuối ngày tại TP. Hồ Chí Minh** — giúp các gian bếp đối tác đưa những phần ăn tươi ngon còn lại cuối ngày đến đúng người cần với mức giá tiết kiệm, đặt giữ miễn phí trực tuyến và thanh toán trực tiếp tại quầy.

---

## Tổng quan sản phẩm & Vấn đề lãng phí thực phẩm

Mỗi tối trước giờ đóng quầy, nhiều quán cơm, tiệm bánh và quán cà phê tại TP. Hồ Chí Minh vẫn còn dư những phần ăn chất lượng tốt. **Vừa Ngon Vừa Hời (VNVH)** giải quyết bài toán này qua quy trình tinh gọn:

1. **Khám phá theo khung giờ thực (Vietnam GMT+7):** Hiển thị túi phần ăn còn lượt đặt trong ngày, tự động ẩn túi hết suất, tạm dừng hoặc quá giờ chốt đơn.
2. **Đặt giữ miễn phí — trả tại quán:** Khách giữ suất trực tuyến, nhận **Vé CBT & mã QR**, đến quầy đối tác đúng khung giờ và thanh toán trực tiếp tại quán.
3. **Vận hành quầy & đối soát:** Cửa hàng xác nhận giao túi qua mã QR/PIN, và quản trị viên theo dõi tồn kho, trạng thái nhận túi và đối soát minh bạch.

---

## Tính năng & Trạng thái hiện tại

| Nhóm tính năng | Trạng thái trên repo | Hỗ trợ trong Local Demo (`bun run demo`) |
| --- | --- | --- |
| Landing, Explore, bộ lọc, trang chi tiết túi (`/`, `/explore`, `/bags/$id`) | Live | Có (dữ liệu giả lập) |
| Dinner Clock & lịch mở nhận theo giờ Việt Nam | Live | Có (dữ liệu giả lập) |
| Xác thực OTP khách hàng & hồ sơ cá nhân | Live (qua BFF) | Có (OTP giả lập) |
| Giữ túi, Vé CBT, mã QR cục bộ & lịch sử đặt (`/my-reservations`) | Gated theo feature flag | Có (in-memory) |
| Thẻ tích tem & Golden Ticket (Loyalty L01) | Preview / Flag OFF mặc định | Có (xem trước theo fixture) |
| Admin Workspace (`/admin`: tồn kho, đơn giữ, đối soát) | Gated theo feature flag | Có (in-memory) |
| Thanh toán trực tuyến / gửi email thật / Rescue Club L02 | Chưa kích hoạt | Không (không gửi thật) |

> **Lưu ý:** Một bản clone chưa cấu hình biến môi trường sẽ **không** kết nối tới backend thật. Để chạy thử đầy đủ các luồng tương tác mà không cần thông tin bí mật, hãy dùng **Local Demo Mode** (`bun run demo`).

---

## Công nghệ sử dụng

- **Frontend & SSR:** React 19, TypeScript, TanStack Start / TanStack Router, TanStack Query, Tailwind CSS v4, Radix UI, Lucide Icons, GSAP.
- **Server / BFF:** Nitro + Cloudflare Workers (`/api/v2/*` BFF với chính sách target fail-closed).
- **Database (môi trường độc lập):** Supabase (PostgreSQL + RLS + RPCs).
- **Testing & Tooling:** Bun (`bun.lock`), Vite 8, Vitest, Testing Library, Playwright.

---

## Kiến trúc tổng quan

```mermaid
flowchart LR
    Browser["Trình duyệt (React + TanStack Router)"]
    DemoProxy["Local Demo Proxy (:4174)\nscripts/local-dev-fixtures.mjs"]
    Vite["Vite Dev Server (:4173)"]
    BFF["Cloudflare Worker BFF (/api/v2/*)"]
    Supa["Supabase PostgreSQL + Auth + RLS"]

    Browser -->|"bun run demo (cô lập 100%)"| DemoProxy
    DemoProxy -->|"UI / Assets / HMR"| Vite
    DemoProxy -->|"/api/v2/* (in-memory fixtures)"| DemoProxy

    Browser -.->|"Production / Staging"| BFF
    BFF -.->|"Target policy fail-closed"| Supa
```

---

## Cấu trúc thư mục chính

```text
├── src/
│   ├── routes/                  # TanStack file-based routes (/, /explore, /bags/$id, /admin, ...)
│   ├── components/
│   │   └── marketplace-lite/    # UI Marketplace, Dinner Edition, Product Detail, Admin Workspace
│   ├── lib/
│   │   ├── marketplace/         # Domain logic (pickup-window, checkout, catalog, APIs)
│   │   └── analytics/           # PostHog wrapper có kiểm soát đồng ý người dùng
│   └── server/api-v2/           # BFF handlers, session, authorization, environment guard
├── scripts/
│   ├── demo.mjs                 # Trình khởi chạy one-command Local Demo
│   └── local-dev-fixtures.mjs   # Fixture server & HTTP/WS proxy cô lập trên 127.0.0.1
├── supabase/
│   ├── migrations/              # SQL migrations từng phần
│   └── staging/                 # Kịch bản SQL baseline, loyalty, kiểm tra staging
├── tests/e2e/                   # Kiểm thử trình duyệt Playwright
└── docs/                        # Tài liệu thiết lập, Demo Mode và kiến trúc
```

---

## Yêu cầu hệ thống

- **Bun** `>= 1.3` (đã kiểm chứng trên **Bun `1.4.4`**, đồng bộ với `bun.lock`) và **Node.js** `>= 20` (đã kiểm chứng trên **Node.js `v24.21.0`**).
- Hệ điều hành: đã kiểm thử thực tế trên **Windows**; **macOS** và **Linux** tương thích theo thiết kế POSIX nhưng chưa kiểm thử trực tiếp trên máy thật.

---

## Quick Start (One-command Local Demo)

Chạy bản demo tương tác đầy đủ ngay sau khi clone mà **không cần file `.env`** hay bất kỳ API key nào:

```bash
git clone https://github.com/nhaiiz/screenshot-perfect.git
cd screenshot-perfect
bun install --frozen-lockfile
bun run demo
```

Mở trình duyệt tại: **http://127.0.0.1:4174**

- **Đăng nhập Demo nhanh:** Bấm **Đăng nhập Demo** trên thanh điều khiển nổi ở **góc dưới bên phải**, hoặc nhập email bất kỳ (ví dụ `demo@example.com`) và mã OTP bất kỳ khác `000000` (ví dụ `123456`).
- **Đặt lại dữ liệu:** Bấm **Đặt lại dữ liệu** trên thanh điều khiển Demo (hoặc gửi `POST /api/v2/demo/reset`).

Xem chi tiết tại [docs/DEMO_MODE.md](docs/DEMO_MODE.md).

---

## Thiết lập phát triển độc lập & Kiểm thử

Nếu muốn kết nối tới project Supabase riêng của bạn, xem hướng dẫn tại [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md) và mẫu cấu hình trong [.env.example](.env.example).

Các lệnh kiểm thử chính:

```bash
bun run typecheck   # Kiểm tra kiểu TypeScript (tsc --noEmit)
bun run test        # Chạy toàn bộ unit & integration tests (Vitest)
bun run test:e2e    # Chạy kiểm thử trình duyệt (Playwright)
bun run build       # Build production bundle
```

---

## Giới hạn hiện tại

- **Khởi tạo Database độc lập chưa hoàn chỉnh:** Repo hiện chưa cung cấp một lệnh migration duy nhất để dựng lại toàn bộ database tương đương production từ con số 0 (chi tiết xem tại [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md)).
- **Loyalty trong Demo Mode là mô phỏng:** Thẻ tích tem và Golden Ticket trong Demo Mode chỉ đọc/ghi trạng thái giả lập qua fixture & cookie, không chạy qua RPC/hạch toán thật.
- Chế độ Demo lưu dữ liệu tạm trong bộ nhớ tiến trình và sẽ quay về trạng thái ban đầu khi khởi động lại hoặc bấm đặt lại.
- Repo chưa gắn giấy phép mã nguồn mở (Open Source License); vui lòng liên hệ chủ sở hữu trước khi tái phân phối.

---

## Bảo mật & Quyền riêng tư

- Không chứa thông tin khách hàng thật hoặc bí mật vận hành trong mã nguồn.
- Demo Mode chạy trên `127.0.0.1`, bỏ qua các file `.env` cục bộ, fail-closed đối với các route `/api/*` không xác định và không gọi tới Supabase, PostHog, VietQR hay backend thật của VNVH (lưu ý: trình duyệt vẫn có thể tải phông chữ từ Google Fonts CDN khi trực tuyến).
- Xem chính sách báo cáo lỗ hổng tại [SECURITY.md](SECURITY.md) và hướng dẫn đóng góp tại [CONTRIBUTING.md](CONTRIBUTING.md).
