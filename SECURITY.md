# Chính sách bảo mật (Security Policy)

## Phạm vi & Nguyên tắc

Repository công khai này chỉ chứa mã nguồn ứng dụng, kịch bản kiểm thử với dữ liệu giả lập và tài liệu kỹ thuật.

- Không chứa `SUPABASE_SERVICE_ROLE_KEY`, `BFF_SESSION_KEY`, `CLOUDFLARE_API_TOKEN` hay bí mật vận hành nào.
- Chế độ Local Demo (`bun run demo`) chạy hoàn toàn trên loopback `127.0.0.1`, không kết nối staging/production và không gửi dữ liệu phân tích ra ngoài.
- Các route `/api/v2/*` trên môi trường thật được bảo vệ bởi Cloudflare Worker BFF với kiểm tra target policy fail-closed, xác thực phiên phía server và chính sách RLS trên PostgreSQL.

## Báo cáo lỗ hổng bảo mật

Nếu bạn phát hiện lỗ hổng bảo mật hoặc nghi ngờ rò rỉ thông tin nhạy cảm trong mã nguồn / lịch sử Git:

1. **Không** đăng công khai chi tiết khai thác hoặc giá trị bí mật lên GitHub Issues công khai.
2. Liên hệ trực tiếp chủ sở hữu repository (`@nhaiiz`) qua kênh riêng tư với mô tả vị trí tệp, tác động và bước tái hiện tối thiểu.
3. Chủ sở hữu sẽ tiến hành thu hồi/xoay vòng khóa (nếu cần) và khắc phục trong thời gian sớm nhất.
