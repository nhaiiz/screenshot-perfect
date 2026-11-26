# VNVH V10.2 — Runbook Triển khai & Rollback Staging

Tài liệu này hợp nhất quy trình triển khai, kiểm soát cờ tính năng, kiểm chứng hợp đồng D3 và nguyên tắc rollback an toàn cho ứng viên **V10.2** trên nhánh `feat/v10-2-unified-integration`. **V10.1** vẫn đang hoạt động trên Staging và **V11** đã hủy vĩnh viễn.

- **Mục tiêu Cloudflare Worker:** `vnvh-staging` (`https://staging.vuangonvuahoi.id.vn`)
- **Mục tiêu Supabase Staging (khóa bởi `BFF_TARGET_POLICY`):** `hcwojuuunylyevedibsw` (chặn tuyệt đối project production `avyotdmwfxwqnjtplxuj`)

---

## 1. Hợp đồng D3 đã xác minh (5 trạng thái)

Theo [src/server/api-v2/pickup.ts](../src/server/api-v2/pickup.ts), [src/lib/marketplace/pickup-api.ts](../src/lib/marketplace/pickup-api.ts) và [src/components/marketplace-lite/pickup-verify.tsx](../src/components/marketplace-lite/pickup-verify.tsx):

| Trạng thái (`status`) | `reportProof` | `reportProofExpiresAt` | Quy tắc hiển thị & ủy quyền |
|---|---|---|---|
| `verified_early` | `null` | `null` | Không cấp quyền báo nhận món. Đếm ngược theo giờ máy chủ tới `pickupStartsAt`; khi tới giờ nhận, quầy bắt buộc nhập lại PIN 6 chữ số để gọi `POST /api/v2/pickup/verify` mới. |
| `eligible` | Hợp lệ (AES-256-GCM) | Hợp lệ (`<= min(verifiedAt + 5m, pinExpiresAt, deadline)`) | Được phép gửi báo nhận món qua `POST /api/v2/pickup/reports` kèm `Idempotency-Key`. |
| `supplemental` | Hợp lệ (AES-256-GCM) | Hợp lệ (`<= min(verifiedAt + 5m, pinExpiresAt, deadline)`) | Trong kỳ bổ sung (sau `pickupEndsAt`, trước `reportingDeadline` D2); chỉ báo cáo phần đã giao thực tế. |
| `already_reported` | `null` | `null` | Ưu tiên tuyệt đối hơn `reporting_expired` kể cả sau D2. Chỉ trả đúng 5 khóa `{ status, reportedAt, reconciliationStatus: "pending", reportProof: null, reportProofExpiresAt: null }`. |
| `reporting_expired` | `null` | `null` | Trả từ đúng D2 nếu chưa có báo cáo. Chỉ trả đúng 5 khóa `{ status, verifiedAt, reportingDeadline, reportProof: null, reportProofExpiresAt: null }`. |

**Bất biến bảo mật & công bố tối thiểu:**
- `POST /api/v2/pickup/reports` chỉ giải mã proof được ký/mã hóa từ máy chủ cho `eligible` và `supplemental`; trạng thái `verified_early` không thể ủy quyền báo nhận món dưới bất kỳ hoàn cảnh nào.
- Hai trạng thái cuối (`already_reported`, `reporting_expired`) không lộ số phần ăn, khung giờ nhận, hay định danh vé/cửa hàng ở BFF lẫn giao diện.
- Không lưu hay ghi vào tài liệu/báo cáo/analytics/storage bất kỳ mã PIN, mã QR hay chuỗi `reportProof` nào.

---

## 2. Tác động cờ `BFF_RESERVATIONS_ENABLED` & nguyên tắc đóng nhận đơn

Căn cứ kiểm chứng mã nguồn [src/server/api-v2/handler.ts](../src/server/api-v2/handler.ts#L137-L237) và [src/server/api-v2/catalog.ts](../src/server/api-v2/catalog.ts#L111):

1. **Tắt `BFF_RESERVATIONS_ENABLED="false"` (hoặc `BFF_CUSTOMER_AUTH_ENABLED="false"`) cắt toàn bộ 4 tuyến của khách hàng (`404 NOT_FOUND`):**
   - `POST /api/v2/reservations` (tạo đơn mới)
   - `GET /api/v2/me/reservations` (xem danh sách vé của tôi)
   - `GET /api/v2/me/reservations/:id` (xem chi tiết vé / QR)
   - `POST /api/v2/me/reservations/:id/cancel` (khách tự hủy vé)
   - Ngoài ra, `GET /api/v2/catalog/bags` chuyển từ view `catalog_reservation_bags_v1` về `catalog_rescue_bags`.
2. **Không ảnh hưởng quầy pickup và Admin:**
   - `POST /api/v2/pickup/verify` và `POST /api/v2/pickup/reports` đi qua `BFF_PICKUP_ENABLED` (không cần phiên khách hàng).
   - `GET/POST /api/v2/admin/*` đi qua `BFF_ADMIN_LITE_ENABLED` + `admin.operations`; `POST /api/v2/admin/stores/:id/pickup-pin/(rotate|revoke)` đi qua `BFF_PICKUP_ENABLED` + `admin.operations`.
3. **Quy định đóng nhận đơn:**
   - **Không được tắt `BFF_RESERVATIONS_ENABLED` sớm** khi vẫn còn vé đã cam kết đang hoạt động cần khách hàng truy cập hoặc tự hủy.
   - Đóng nhận đơn mới bằng điều khiển nghiệp vụ đã duyệt qua Admin API: `POST /api/v2/admin/bags/:id/intake` với trạng thái `paused` hoặc `closed` (hoặc trên V10.2 chuyển cửa hàng sang `INACTIVE` qua `PUT /api/v2/admin/stores/:id/publication`), đồng thời giữ `BFF_RESERVATIONS_ENABLED="true"` và `BFF_CUSTOMER_AUTH_ENABLED="true"` cho tới khi hoàn tất phục vụ mọi vé đang bảo vệ.

---

## 3. Trình tự triển khai Staging bắt buộc (12 bước)

Thực hiện tuần tự, không bỏ bước:

1. **Đóng nhận đặt chỗ mới bằng điều khiển nghiệp vụ đã duyệt:** Chuyển trạng thái nhận đơn các túi đang mở sang `paused`/`closed` qua Admin intake (`set_reservation_intake_v1`); chưa tắt `BFF_RESERVATIONS_ENABLED`.
2. **Giữ quyền truy cập vé đã cam kết:** Duy trì `BFF_CUSTOMER_AUTH_ENABLED="true"` và `BFF_RESERVATIONS_ENABLED="true"` để khách vẫn xem vé QR và tự hủy hợp lệ nếu còn trong hạn.
3. **Xử lý dứt điểm các đơn được bảo vệ & báo cáo pickup tồn đọng:** Phối hợp quầy và Admin hoàn tất báo cáo giao túi (`report_store_pickup_v1`) và đối soát cho mọi đơn còn mở của đợt chạy thử.
4. **Kết thúc an toàn đợt chạy thử vận hành V10.1 (`V10.1 operational preview`):** Xác nhận không còn đơn `confirmed` hoặc giao dịch nhận món chưa đóng của phiên thử trước khi khóa bảo trì DB.
5. **Bảo toàn hàng đợi email outbox của đợt preview:** Không truncate/xóa bảng hay bản ghi email outbox/cron hiện có; tắt hoặc giữ nguyên hàng đợi theo quy trình vận hành để không mất dữ liệu kiểm chứng hoặc gây gửi trùng ngoài ý muốn.
6. **Xác minh sao lưu, khả năng khôi phục và tiền kiểm migration:**
   - Tạo và xác minh khả năng khôi phục bản backup DB Staging (`hcwojuuunylyevedibsw`).
   - Kiểm tra không có `PGHOSTADDR` / `PGSERVICEFILE` ghi đè; xác minh quyền installer (cùng owner PR01/PR05.4, có `ADMIN OPTION` trên `cbt_pickup_api` và `cbt_admin_lite_api`, có quyền cấp `CREATE` trên `public`, hai role API chưa có `CREATE` trên `public`, không có self-grant trùng grantor).
7. **Cài đặt D3 SQL đúng 1 lần ([early-ticket-verification.sql](../supabase/staging/v10-2-d3/review/early-ticket-verification.sql)):**
   - Xác minh SHA-256 trước khi nối DB: `e44b67892e9320533358ff424fe1720184b736115cc4267125e3acfc2dcb1f0f`.
   - Cài đặt additive (`public.pickup_verification_v2(uuid)` owner `cbt_pickup_api`, `row_security=on`, `EXECUTE` chỉ cho `service_role`), giữ nguyên `pickup_verification_v1` và `report_store_pickup_v1`. Không chạy tệp `local/native.sql` lên hosted.
8. **Cài đặt Partner Publication SQL đúng 1 lần ([partner-publication.sql](../supabase/staging/v10-2-partner/review/partner-publication.sql)):**
   - Xác minh SHA-256 trước khi nối DB: `7a0015b034b06fb3005558832f01ba1879666b1f86d0d5d5e97ed30445278d77`.
   - Không có `IF NOT EXISTS` (không idempotent nếu chạy lần hai). Ngay khi `COMMIT`, toàn bộ cửa hàng cũ và mới đều mang `publication_state = 'DRAFT'`, các view công khai (`catalog_stores`, `catalog_rescue_bags`, `catalog_reservation_bags_v1`) rỗng cho tới khi được công bố thủ công ở Bước 10.
9. **Triển khai đồng bộ Frontend + BFF Worker V10.2:**
   - Build và deploy đồng thời bundle Worker + static `ASSETS` lên `vnvh-staging` (`https://staging.vuangonvuahoi.id.vn`) trong một lượt chuyển lưu lượng sau khi DB migration đã `COMMIT`.
   - Lưu ý cấu hình [wrangler.staging.json](../wrangler.staging.json): bản trong repo đang đặt sẵn `BFF_RESERVATIONS_ENABLED="false"`, `BFF_PICKUP_ENABLED="false"`, `BFF_ADMIN_LITE_ENABLED="false"`; ở bước này phải bật `BFF_ADMIN_LITE_ENABLED="true"` và `BFF_PICKUP_ENABLED="true"` (giữ `BFF_RESERVATIONS_ENABLED="false"` và giữ Cloudflare Access bật trong lúc chuẩn bị kích hoạt & smoke test).
10. **Chỉ kích hoạt thủ công các UUID đối tác tổng hợp (synthetic partner) đã phê duyệt qua Admin có audit:**
    - Dùng giao diện Admin / `PUT /api/v2/admin/stores/:id/publication` (`admin_set_partner_publication_v1`) với `expectedState: "DRAFT"`, `state: "ACTIVE"`, lý do rõ ràng cho từng UUID được duyệt để ghi nhận vào `cbt_admin_lite.partner_publication_history`. Tuyệt đối không chạy SQL bật `ACTIVE` hàng loạt.
11. **Chạy smoke test có kiểm soát:**
    - Xác nhận catalog công khai chỉ hiển thị đối tác tổng hợp đã kích hoạt `ACTIVE`; Admin catalog hiển thị đầy đủ `DRAFT`/`ACTIVE`/`INACTIVE` và túi chưa lên lịch; kiểm tra board đối soát 7 chỉ số; kiểm tra D3 `POST /api/v2/pickup/verify` không cấp proof khi `verified_early`, chỉ cấp proof cho `eligible`/`supplemental`, và giữ response 5 khóa tối giản cho `already_reported`/`reporting_expired`.
12. **Xin phê duyệt riêng trước khi mở lại nhận đặt chỗ:**
    - Chỉ bật lại `BFF_RESERVATIONS_ENABLED="true"` và mở lại `intake` túi khi có phê duyệt riêng sau kết quả smoke test.

---

## 4. Tham chiếu Rollback Worker & Bất biến An toàn

**Tham chiếu phiên bản Cloudflare Worker V10.1 đã báo cáo trước đó (bắt buộc xác minh trực tiếp trên Cloudflare/Staging trước mọi đợt triển khai mới):**
- **V10.1 operational preview ON:** `749777d8-88f5-41fa-a4dc-fcb3fd12acce`
- **V10.1 operational flags OFF:** `40b943c9-f292-430f-8141-7394339dc96f`
- **Nhánh Git V10.1 tương ứng:** `feat/v10-1-taste-refinement` (`6d4db785f12911588e2c64554e3218cfb919d623`)

**Nguyên tắc an toàn bắt buộc khi rollback:**
1. **Không đảo ngược DB migration:** Giữ nguyên `public.pickup_verification_v2`, cột `public.stores.publication_state`, trigger `cbt_admin_lite.require_active_reservation_store()` và bảng `cbt_admin_lite.partner_publication_history`. Việc gỡ bỏ `v2` (nếu có) chỉ làm sau phê duyệt riêng khi đã xác nhận 100% không còn caller.
2. **Không xóa lịch sử hay đơn hàng:** Không bao giờ xóa bản ghi trong `cbt_admin_lite.partner_publication_history` hoặc bảng đặt chỗ `cbt_reservation.reservations`.
3. **Phục vụ đơn đã cam kết & tác động của Partner SQL khi lùi Worker:**
   - Luồng D3 `v1` (`pickup_verification_v1`, `report_store_pickup_v1`) và idempotent replay đơn đã cam kết trước `INSERT` trigger vẫn hoạt động bình thường.
   - Tuy nhiên, nếu Partner SQL đã `COMMIT`, lùi về Worker V10.1 không có Admin private catalog sẽ làm giao diện Admin V10.1 không nhìn thấy cửa hàng `DRAFT`/túi chưa lên lịch. Giữ Cloudflare Access bật, giữ đóng nhận đơn mới qua cơ chế an toàn, và chỉ nới bộ lọc hoặc chuyển lưu lượng khi có bản vá/Worker tương thích đã duyệt.

---

## 5. Ghi nhận Hiện trạng Kiểm chứng PostgreSQL (Mở cho Rà soát Backend Độc lập)

- **Bằng chứng clone cục bộ (PostgreSQL 17.12):**
  - **Clone 1** (`vnvh-partner-pg-38dbb745/data`, cài `early-ticket-verification.sql`): Partner **11/11**, D3 **10/10** (với fixture được làm mới khung giờ tạm trong giao dịch `ROLLBACK` do timestamp snapshot từ 13:34 đã trôi quá giờ tại thời điểm chạy 17:34).
  - **Clone 2** (`vnvh-d3-pg-f2841df1/data`): D3 **10/10**, Partner **10/11** (lỗi Check 11). Kiểm tra `pg_get_functiondef` chứng minh snapshot cũ trong `vnvh-d3-pg-f2841df1` mang hàm trigger `cbt_admin_lite.require_active_reservation_store()` phiên bản cũ thiếu kiểm tra `INTAKE_UNAVAILABLE` trên `cbt_reservation.bag_schedules`, khác với tệp SQL hợp nhất hiện tại.
- **Tính toàn vẹn DDL:** Hai tệp SQL ứng viên trong repo hoàn toàn nguyên vẹn so với SHA-256 đã chốt và **không** sử dụng `IF NOT EXISTS` để che giấu chênh lệch schema.
- **Hạng mục mở bắt buộc trước phát hành Staging:** Cài đặt tuần tự mới hoàn toàn cả hai migration (`early-ticket-verification.sql` và `partner-publication.sql`) lên một bản sao **V10.1 baseline sạch chưa qua nâng cấp** vẫn **chưa được kiểm chứng cục bộ** và đang mở cho lượt rà soát backend độc lập.
