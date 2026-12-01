# L01.2 — THE RESCUE CLUB

Baseline `7ac2b42e4a0cf4077a503fe7f0f2aa7b8c9cea9f`. SQL tại `supabase/staging/l01-loyalty/review/loyalty.sql`. BFF và chiến dịch mặc định tắt. Migration không tạo chiến dịch, không backfill, không cấp quyền đổi túi cho client.

## Nguồn dữ liệu và giao dịch

- `cbt_reservation.reservations` giữ UUID Auth, số lượng đặt, giá cam kết, thời điểm tạo, ngày lấy túi ICT và thời điểm hủy. Trạng thái `expired` trong API là trạng thái suy ra theo thời gian, không phải bằng chứng no-show.
- `public.admin_reconcile_v1` ghi revision riêng cho `pickup` và `payment`, kể cả sau giờ lấy túi. Store report chỉ là báo cáo. Sự kiện chính thức là revision mới nhất trong `cbt_admin_lite.reconciliation_history`, với `pickup=confirmed`, `payment=reconciled` và số tiền thu khớp chính xác giá cam kết lớn hơn 0.
- Trigger AFTER INSERT xử lý dưới khóa giao dịch hiện có của reservation, rồi khóa loyalty theo tài khoản. Tích dấu, ghi ledger và phát một quyền thưởng tại dấu thứ ba nằm trong cùng giao dịch với revision. Replay không chèn revision mới. Lỗi hạ tầng làm giao dịch rollback. Trường hợp nghiệp vụ chưa đủ bằng chứng ghi `review_required` và cho phép revision gốc commit.
- Mỗi khách có một thẻ hiện hành mỗi chiến dịch, tối đa ba dấu. Quyền thưởng có ID bằng ID thẻ, được giữ bởi tối đa một redemption chưa giải phóng. Hủy hợp lệ theo RPC hiện tại giải phóng quyền trong giao dịch trả kho và quota. Xác nhận nhận túi thưởng chính thức đóng thẻ hiện hành và mở chu kỳ mới với 0 dấu. Túi thưởng không tích dấu.
- `hold_reward` là nguyên mẫu SQL nội bộ, yêu cầu subject CUSTOMER có hồ sơ, quyền thưởng thuộc chủ tài khoản và `redemption_ready=true`. Hàm gọi `create_reservation_v1` giữ nguyên điều kiện ACTIVE, cửa sổ đặt, stock, quota ICT và idempotency. Kiểm tra giá và quyền thưởng diễn ra trước commit, nên thất bại rollback cả reservation, stock và email outbox. Khóa theo thứ tự customer/bag của Reservation Core trước khi lấy khóa loyalty. Không có khóa ngược từ loyalty về customer/bag.
- Các bảng dùng FORCE RLS, role chạy hàm NOLOGIN/NOBYPASSRLS và chỉ có quyền cột cần dùng. Ledger không cấp UPDATE/DELETE cho role này. RPC công khai duy nhất dùng subject từ JWT đã được PostgREST xác thực và từ chối danh tính ADMIN/SELLER theo helper PR05.1/PR05.2. Không có API tích dấu.

## Hợp đồng dành cho Antigravity

`GET /api/v2/me/loyalty`, session CUSTOMER cùng origin, không có query hay body. Không phụ thuộc cờ Reservation. Nếu chạy với cờ tắt, trả `404 NOT_FOUND`. Nếu cờ bật mà chưa đăng nhập, trả `401 UNAUTHENTICATED`. Tài khoản vận hành hoặc hồ sơ CUSTOMER chưa hoàn tất bị từ chối `403`. Upstream lỗi hoặc trả sai chủ tài khoản trả `502 LOYALTY_UNAVAILABLE`. Kết quả `Cache-Control: no-store`.

```json
{
  "campaignId": "61100000-0000-4000-8000-000000000001",
  "cardId": null,
  "cycle": 1,
  "stamps": 0,
  "stampsRequired": 3,
  "state": "earning",
  "reward": null,
  "updatedAt": null
}
```

`state` là `inactive`, `earning` hoặc `complete`. Khi inactive, campaignId, cardId, cycle, reward và updatedAt là null. `complete` trả `reward: { id, state: "available" | "held", maxListedPriceVnd: 39000 }`. `updatedAt` là thời điểm cập nhật thẻ, không phải thời điểm cập nhật trạng thái giữ quyền. BFF loại bỏ UUID khách khỏi JSON đầu ra.

Đề xuất sau khi có quyết định tài chính

- `GET /api/v2/me/loyalty/rewards` trả danh sách quyền của chủ session, cùng enum và giới hạn giá. Có thể dùng luôn `reward` trong GET hiện tại nếu UI chỉ cần quyền hiện hành.
- `GET /api/v2/me/loyalty/eligible-bags` trả catalog đang mở, có stock, store ACTIVE và giá trong `1..39000`. Kết quả đọc chỉ là ảnh chụp, giao dịch đổi túi phải kiểm tra lại.
- `POST /api/v2/me/loyalty/redeem` dùng session, CSRF và `Idempotency-Key`, JSON `{ rewardId, bagId }`, số lượng cố định 1. Đề xuất trả `201` lần đầu, `200` khi replay cùng ID, `409` khi hết quyền, xung đột key, kho, cửa đặt hay quota. Dùng Dinner Ticket hiện tại. Ba endpoint này chưa được mở.

## Giá và quyết định cần chốt

Giữ invariant `total_price_vnd = quantity * unit_price_vnd` và ý nghĩa giá cam kết của API cũ. Redemption nội bộ lưu giá niêm yết, giảm giá bằng giá niêm yết và số khách phải trả bằng 0. Collection thực tế vẫn nằm trong revision payment. Cần bổ sung trường giá phải trả/giảm giá cùng nguồn funding và khoản phải trả đối tác sau khi PO duyệt. Chưa có căn cứ tính settlement, hoàn tiền hay ghi VNVH funding như tiền mặt khách trả. Trước khi mở đổi túi, cần cập nhật BFF/ADMIN/Dinner Ticket/email để cùng hiển thị gross, discount, payable và thực thu đúng nghĩa. Trigger outbox hiện tại vẫn xếp email thông thường nếu gọi nguyên mẫu, nên nguyên mẫu chưa thể cấp cho client.

- L8 hiện chỉ tự tích khi reservation và cả hai revision đều từ mốc chiến dịch. Reservation trước mốc nhưng giao sau mốc vào diện review. Không quét lịch sử.
- Số lượng thực giao chưa được lưu. Nhiều túi cần quyết định cho phép dùng xác nhận toàn đơn làm bằng chứng. `whole_reservation_pickup` mặc định tắt. Thu thiếu, thu dư và revision sửa trước khi tích cần review. Khi đã tích, revision sửa chỉ ghi thêm review, quyền thưởng giữ nguyên.
- `discard_overflow` mặc định tắt. Giao dịch vượt số dấu còn thiếu được đưa vào review cho đến khi chính sách có hiệu lực. Nguyên mẫu dùng quota hiện tại, giới hạn giá cứng và không thực hiện trả phần chênh hay hoàn tiền.
- Cần PO chốt xử lý giao/thu một phần, no-show, đảo reconciliation, hoàn tiền sau khi dùng thưởng, đóng chiến dịch khi còn quyền, nguồn chứng từ funding và cơ sở thanh toán đối tác. Không tự thu hồi quyền trong các trường hợp này. No-show không có revision mới thì không có sự kiện tự động.

## Cài đặt, kiểm thử và dừng tính năng

1. Xác minh backup và khả năng phục hồi riêng trước mọi lần cài hosted. Xác minh bản Reservation Core, Partner Publication, PR05.4, Auth helper và ACL/role membership của installer `postgres` khớp. Cần sở hữu hai bảng nguồn, quyền tạo schema/role, REFERENCES đến Auth và quyền chuyển sang role hiện đang sở hữu hai helper. Migration cố ý dừng khi có collision. Chuẩn bị cài SQL trong một giao dịch, sau đó phát hành BFF với `BFF_LOYALTY_ENABLED=false`. Giữ `redemption_ready=false`, email và Reservation theo cấu hình đã duyệt. Kích hoạt campaign/flag cần phê duyệt riêng.
2. Native fixtures dùng PostgreSQL 17.12 mới trên loopback, PR01–PR05.4, Partner Publication và EMAIL-02, Auth mô phỏng theo bootstrap PR02. Dùng `local/native.sql` rồi `bun --no-env-file local/concurrency.ts <psql> <port>` trong thư mục `supabase/staging/l01-loyalty`. Dữ liệu hoàn toàn tổng hợp. Kiểm tra lại Auth/RLS của hệ thống managed ở bước hosted riêng.
3. Nếu giao dịch cài thất bại, xác minh catalog trước khi thử lại. Sau commit, đóng quyền gọi redemption nếu từng được mở, tắt cờ BFF, dừng tác vụ ADMIN đang đối soát, chờ giao dịch đang chạy hoàn tất rồi tắt campaign. Giữ trigger xử lý hủy quyền đang giữ và lịch sử chỉnh sửa. Dừng ghi mới không làm mất lịch sử. Campaign tắt hiện ẩn thẻ trên API, chưa phải chính sách kết thúc chiến dịch cho khách. Khi đã có lịch sử tài chính, không drop schema hay đổi ngược các revision. Xử lý quyền đang giữ trước khi gỡ tích hợp. Rollback ứng dụng về phiên bản trước có thể giữ toàn bộ bảng và bằng chứng SQL.
