# V10.2 D3 — Xác minh vé trước giờ nhận

## Hợp đồng cho Antigravity

Giữ commit UX nền `cdbcb8e6a760c7885b665a9c7f85a96f8026bfd9` để tích hợp riêng. Sau khi triển khai D3, frontend gọi cùng origin `POST /api/v2/pickup/verify` với `Content-Type: application/json`, `X-CSRF-Token` từ phiên BFF, cookie CSRF và body `{ "qrToken": "<token từ fragment>", "pin": "<6 chữ số>" }`. Quyền quầy đến từ QR có chữ ký và PIN còn hiệu lực của đúng cửa hàng. Không yêu cầu phiên CUSTOMER hoặc ADMIN cho thao tác quầy.

Ví dụ HTTP 200 đã xác minh trước giờ nhận, dùng giờ Việt Nam:

```json
{
  "status": "verified_early",
  "quantity": 2,
  "pickupStartsAt": "2026-11-26T18:00:00+07:00",
  "pickupEndsAt": "2026-11-26T19:00:00+07:00",
  "reportingDeadline": "2026-11-26T19:30:00+07:00",
  "verifiedAt": "2026-11-26T17:40:00+07:00",
  "reportedAt": null,
  "reconciliationStatus": null,
  "reportProof": null,
  "reportProofExpiresAt": null
}
```

- `verified_early` trước giờ bắt đầu nhận. Quầy có thể chuẩn bị số phần ăn được xác minh. Hiển thị đếm ngược từ `verifiedAt` đến `pickupStartsAt`. Khi hết đếm ngược, yêu cầu nhập PIN và gọi lại verify. Đồng hồ trình duyệt chỉ điều khiển hiển thị.
- `eligible` trong khoảng từ giờ bắt đầu nhận đến trước giờ kết thúc. `supplemental` từ giờ kết thúc nhận đến trước `reportingDeadline` (D2, 30 phút). Chỉ hai trạng thái này có chuỗi `reportProof` và `reportProofExpiresAt`. Trong kỳ bổ sung chỉ báo cáo việc đã giao thực tế.
- `already_reported` có `reportedAt` và `reconciliationStatus: "pending"` theo hợp đồng quầy hiện tại. Trạng thái này được ưu tiên sau khi xác minh QR/PIN, kể cả sau D2. Phản hồi chỉ có status, reportedAt, reconciliationStatus và hai trường proof null. Tình trạng xác nhận chính thức và thanh toán vẫn thuộc Admin.
- `reporting_expired` từ đúng D2 nếu vé chưa báo cáo. Phản hồi chỉ có status, verifiedAt, reportingDeadline và hai trường proof null. Báo cáo đã tồn tại được ưu tiên. Cả hai trạng thái cuối không trả số phần, khung giờ nhận hoặc định danh vé/cửa hàng. Vé bị hủy vẫn bị từ chối trước khi phân loại. Các mốc thời gian dùng ISO 8601 có offset.
- QR/PIN sai, PIN bị thu hồi hoặc hết hạn và vé bị hủy dùng cùng `403 { "error": { "code": "PICKUP_VERIFICATION_FAILED" } }`. Giới hạn thử giữ `429 RATE_LIMITED` và `Retry-After`. CSRF, validation và lỗi upstream giữ hợp đồng cũ.

Gửi báo cáo qua `POST /api/v2/pickup/reports` với cùng cơ chế CSRF, header `Idempotency-Key` và body `{ "reportProof": "<proof vừa cấp>" }`. Giữ cùng khóa khi thử lại cùng thao tác. `201 reported` cho lần ghi đầu, `200 already_reported` cho báo cáo đã tồn tại. Cả hai trả `reportedAt` và `reconciliationStatus: "pending"`. Proof hết hạn hoặc bị từ chối dẫn về xác minh PIN lại. Không lưu PIN, QR hoặc proof vào storage hay analytics.

## SQL và tương thích triển khai

[SQL ứng viên](../supabase/staging/v10-2-d3/review/early-ticket-verification.sql) chỉ thêm `public.pickup_verification_v2(uuid)`, owner `cbt_pickup_api`, fixed search path, `row_security=on` và EXECUTE cho `service_role`. Verify đọc vé và PIN, tiêu thụ bộ đếm thử hiện có, giữ nguyên tồn, báo cáo và đối soát. Proof hết hạn tại mốc sớm nhất trong 5 phút kể từ xác minh, hạn PIN và D2. `report_store_pickup_v1` giữ nguyên kiểm tra giờ, cửa hàng, phiên bản PIN, trạng thái vé và chống trùng trong giao dịch.

SHA-256 của SQL D3 là `e44b67892e9320533358ff424fe1720184b736115cc4267125e3acfc2dcb1f0f`.

Sau phê duyệt riêng, kiểm tra quyền ADMIN OPTION trên `cbt_pickup_api`, quyền cấp CREATE trên `public` của installer và điều kiện không xung đột quyền tạm. Cài SQL một lần, xác minh owner/ACL, rồi mới triển khai cặp BFF D3 và frontend đã cập nhật hợp đồng. V10.1 tiếp tục dùng RPC `v1`. Nếu cần quay lui ứng dụng, đưa Worker về bản dùng `v1`; RPC `v2` có thể giữ tại chỗ. Việc gỡ `v2` cần phê duyệt riêng sau khi hết caller. Giữ nguyên SQL PR05.3 đã duyệt.

[Ca PostgreSQL D3](../supabase/staging/v10-2-d3/local/native.sql) dùng fixture tổng hợp của PR05.3 và rollback phần fixture bổ sung. Không chạy tệp này trên hosted.

BFF D3 mở rộng kiểu phản hồi HTTP của verify. Chỉ ghép với frontend đọc theo status và chấp nhận dữ liệu rút gọn cho hai trạng thái cuối. Khi quay lui, đưa frontend và BFF về cùng phiên bản trong một lần chuyển lưu lượng, giữ SQL v2 cùng dữ liệu hiện có.

Bằng chứng đã lưu: PostgreSQL 17.12 D3 10/10, PR05.2 34/34, PR05.3 14/14, PR05.4 17/17. SQL và checksum giữ nguyên qua lần thu gọn phản hồi BFF.
