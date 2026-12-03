# Thiết lập phát triển độc lập (Local Setup)

Tài liệu này hướng dẫn hai cách chạy Vừa Ngon Vừa Hời (VNVH) ở môi trường cục bộ:

1. **Chế độ Demo cô lập (Khuyến nghị cho đánh giá, portfolio, review UI/UX):** Không cần `.env`, không cần Supabase hay Cloudflare. Xem [DEMO_MODE.md](./DEMO_MODE.md) hoặc chạy:
   ```bash
   bun install --frozen-lockfile
   bun run demo
   ```
2. **Phát triển độc lập với backend Supabase riêng:** Dành cho nhà phát triển muốn kết nối cơ sở dữ liệu riêng.

---

## 1. Chuẩn bị biến môi trường

Sao chép file mẫu:

```bash
cp .env.example .env
```

> **Quan trọng:** Không commit `.env` hoặc `.dev.vars` lên Git. Tất cả file `.env*` (trừ `.env.example`) đã được loại trừ trong `.gitignore`.

### Phân loại biến trong `.env.example`

| Nhóm biến | Phạm vi | Ghi chú |
| --- | --- | --- |
| `VITE_APP_ENV`, `VITE_SUPABASE_*` | Client-side (Public) | Được Vite đóng gói vào trình duyệt. Chỉ dùng publishable/anon key. |
| `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, `VITE_ANALYTICS_ENV` | Client Analytics (Tùy chọn) | Bỏ trống nếu không bật PostHog. Tuyệt đối không dùng `phx_*`. |
| `BFF_APP_ENV`, `BFF_APP_ORIGIN`, `BFF_SUPABASE_*`, `BFF_TARGET_POLICY` | Server-only BFF | **Vite không tự nạp biến server cho Cloudflare Worker.** Phải cấu hình qua `wrangler` runtime bindings hoặc `.dev.vars` khi chạy `wrangler dev`. |
| `BFF_*_ENABLED` | Server Feature Flags | Bật/tắt các nhóm API (`/api/v2/auth`, `/api/v2/reservations`, `/api/v2/pickup`, `/api/v2/admin`, loyalty). |
| `BFF_SESSION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CLOUDFLARE_API_TOKEN` | Hosting Secrets | Chỉ nạp qua `wrangler secret put` hoặc GitHub Actions Secrets. |

---

## 2. Giới hạn về khởi tạo Database sạch (Fresh DB Setup)

Hiện tại thư mục `supabase/` gồm:

- `supabase/migrations/`: các migration gia tăng (ví dụ `20261116000100_pr01_legacy_access_containment.sql`).
- `supabase/staging/`: các kịch bản SQL theo từng mô-đun (`baseline/`, `pr01/`, `l01-loyalty/`, `b01-media/`, `v10-2-d3/`, `v10-2-partner/`, `seed/`).

**Giới hạn đã biết:** Repository hiện **chưa** cung cấp một lệnh hoặc bộ migration đơn nhất để dựng lại toàn bộ schema Supabase sạch từ con số 0 cho môi trường mới hoàn toàn. Các file trong `supabase/staging/` được thiết kế cho quy trình kiểm tra và nâng cấp trên staging có kiểm soát.

Nếu bạn chỉ cần kiểm thử giao diện, luồng đặt giữ, vé QR, Loyalty preview hoặc Admin workspace, hãy sử dụng `bun run demo`.

---

## 3. Lệnh kiểm tra nhanh

```bash
bun run typecheck   # Kiểm tra TypeScript
bun run test        # Chạy Vitest (unit + integration)
bun run test:e2e    # Chạy Playwright E2E trên fixture cục bộ
bun run build       # Kiểm tra build production
```
