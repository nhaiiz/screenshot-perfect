# Hướng dẫn đóng góp (Contributing)

Cảm ơn bạn đã quan tâm tới **Vừa Ngon Vừa Hời (VNVH)**.

## Quy trình phát triển chuẩn

1. Tạo nhánh mới từ `main`:
   ```bash
   git checkout main
   git pull origin main
   git checkout -b feat/mo-ta-ngan-gon
   ```
2. Cài đặt phụ thuộc khớp lockfile:
   ```bash
   bun install --frozen-lockfile
   ```
3. Chạy Demo cục bộ để kiểm tra giao diện & luồng người dùng:
   ```bash
   bun run demo
   ```
4. Chạy kiểm tra trước khi tạo Pull Request:
   ```bash
   bun run typecheck
   bun run test
   bun run build
   ```

## Nguyên tắc bảo mật & dữ liệu

- **Tuyệt đối không commit** file `.env`, `.dev.vars`, token, API key, khóa ký phiên (`BFF_SESSION_KEY`), hoặc thông tin cá nhân của khách hàng thật.
- Mọi fixture kiểm thử phải sử dụng dữ liệu tổng hợp (`@example.com`, UUID giả lập, URL `127.0.0.1`).
- Không thay đổi cấu hình target policy hoặc hạ thấp kiểm tra xác thực/RLS để phục vụ test cục bộ.
- Không tự ý thêm giấy phép mã nguồn mở khi chưa có xác nhận từ chủ sở hữu dự án.
