# Chế độ Demo cục bộ (Local Demo Mode)

Chế độ Demo cho phép chạy đầy đủ trải nghiệm **Vừa Ngon Vừa Hời** trên máy cá nhân bằng dữ liệu giả lập (synthetic fixtures), hoàn toàn cô lập khỏi staging/production.

## Khởi chạy nhanh

```bash
bun install --frozen-lockfile
bun run demo
```

Truy cập: **http://127.0.0.1:4174**

---

## Cơ chế cô lập môi trường

Khi chạy `bun run demo`, `scripts/demo.mjs` thực hiện:

1. Kiểm tra xung đột cổng trên `127.0.0.1:4173` (Vite) và `127.0.0.1:4174` (Fixture Proxy).
2. Loại bỏ toàn bộ biến môi trường nhạy cảm theo tiền tố (`VITE_`, `BFF_`, `SUPABASE_`, `POSTHOG_`, `CLOUDFLARE_`, `WRANGLER_`, `RESEND_`, `SMTP_`, `EMAIL_`, `VIETQR_`, `LOVABLE_`, `DATABASE_`, `POSTGRES_`, `PG`, `NITRO_`) và trỏ `envDir` của Vite sang thư mục rỗng tạm thời để Vite không nạp `.env` / `.env.local` thật.
3. Chạy `scripts/local-dev-fixtures.mjs` chỉ lắng nghe trên loopback `127.0.0.1:4174` (truy cập trực tiếp cổng `:4173` cũng bị chặn fail-closed với `/api/*`).
4. **Fail-closed với API lạ:** Mọi request `/api/*` không khớp danh sách fixture nội bộ đều trả về HTTP `404` (`DEMO_API_ROUTE_NOT_FOUND`) thay vì chuyển tiếp ra ngoài.
5. **QR URL cục bộ:** Mọi `qr_url` trả về đều trỏ tới `http://127.0.0.1:4174/pickup/verify#...`, không dùng domain thật hay VietQR thật.
6. **Không gọi dịch vụ backend/analytics/email thật:** Không kết nối Supabase, PostHog, Resend hay backend VNVH (lưu ý: trình duyệt vẫn có thể tải Google Fonts từ CDN nếu có mạng).

---

## Tài khoản & Thao tác Demo

- **Đăng nhập nhanh:** Bấm nút **Đăng nhập Demo** trên thanh `Chế độ Demo cục bộ` ở **góc dưới bên phải** (chỉ kích hoạt sau khi xác minh thành công `/api/v2/demo/status`).
- **Đăng nhập qua form OTP:** Nhập email bất kỳ (ví dụ `demo@example.com`), bấm tiếp tục và nhập mã OTP bất kỳ khác `000000` (ví dụ `123456`; mã `000000` dùng để mô phỏng lỗi sai OTP).
- **Đặt giữ & Vé QR:** Chọn túi còn suất → Giữ túi → Xem vé & mã QR tại `/my-reservations` hoặc hủy vé để trả lại suất vào kho giả lập (hủy lặp lại không cộng dồn tồn kho).
- **Thẻ tích tem & Golden Ticket (Mô phỏng):** Chỉ mô phỏng trạng thái qua cookie/fixture (`fixture_loyalty_mode=0|provisional|three_pending|available|held|cycle2`), không kết nối RPC hay tích điểm thật.
- **Admin Demo (`/admin`):** Xem bảng đơn giữ, danh sách cửa hàng/túi và điều chỉnh tồn kho in-memory.
- **Đặt lại dữ liệu:** Bấm **Đặt lại dữ liệu** trên thanh Demo hoặc gọi `POST http://127.0.0.1:4174/api/v2/demo/reset`.

---

## Phạm vi không hỗ trợ trong Demo Mode

- Dữ liệu chỉ lưu trong RAM của tiến trình `local-dev-fixtures.mjs` và tự reset khi tắt server.
- Không hỗ trợ gửi email xác nhận thật, thanh toán chuyển khoản thật hoặc kích hoạt Rescue Club L02.
- `scripts/demo.mjs` và `scripts/local-dev-fixtures.mjs` chỉ phục vụ phát triển cục bộ, **không** nằm trong bundle Cloudflare Worker production.
