# L01.5 — THE RESCUE CLUB

Baseline `7ac2b42e4a0cf4077a503fe7f0f2aa7b8c9cea9f`, nền L01.2 `b7f64291656b884609b882d432de2329e5b864c8`. Migration hợp nhất thay thế ứng viên L01.2 chưa cài hosted.

## Chính sách và bằng chứng

- **L1–L5, L7, L10–L14.** Một thẻ liên cửa hàng theo UUID Auth, tối đa ba dấu. Dấu xác nhận yêu cầu ADMIN xác nhận giao đủ và thu chính xác giá cam kết lớn hơn 0. Đơn nhiều túi cần số giao chính thức. Cả thời điểm tạo và thời điểm hoàn tất đủ hai điều kiện phải từ mốc chiến dịch. Mỗi reservation góp dấu một lần. Giao dịch vượt số dấu còn thiếu chỉ nhận phần còn chỗ. Nguồn đã bỏ qua không chuyển sang thẻ sau. Reservation đã tạo trước lúc bắt đầu chu kỳ mới cũng không góp vào chu kỳ mới.
- **Dấu tạm.** `POST /api/v2/pickup/reports` nhận thêm `fulfilledQuantity` (1–3), cùng proof, CSRF và idempotency hiện tại. Chỉ RPC bảo vệ bằng proof/PIN/cửa sổ mới ghi trường này. Request cũ vẫn được nhận và không sinh dấu. Báo cáo một phần lưu bằng chứng nhưng không tạo dấu tạm. QR verify không ghi dấu. Một request thay đổi số lượng của báo cáo đã tồn tại trả `409 IDEMPOTENCY_CONFLICT`. Báo cáo chưa xác nhận vẫn không xác nhận thanh toán.
- **Chuyển dấu.** Ledger append-only giữ cùng `reservation_id` cho provisional và confirmed/revoked, cùng revision đối soát. Pending đối soát giữ dấu. Số giao chính thức thiếu hoặc số thực thu không khớp ghi review; nếu đã cấp dấu tạm thì ghi thêm revocation khi có bằng chứng quyết định, không tự cấp lại khi có correction. Dấu xác nhận có ưu tiên hiển thị, dấu tạm còn chỗ xếp theo thời điểm báo cáo, rồi UUID. Các nguồn ngoài slot vẫn được lưu. Pending không giữ quyền tài chính và không chặn một giao dịch chính thức đủ điều kiện.
- **L3, L6, L15, L19–L20.** Quyền thưởng do ba dấu xác nhận phát. Đổi đúng một túi qua Reservation Core, giá `1..39000`, stock, cửa hàng ACTIVE, giờ mở và đóng, quota tối đa 3 túi/ngày ICT. Hủy hợp lệ giải phóng đúng quyền đang giữ và giữ ngữ nghĩa kho/quota hiện có. No-show phải do ADMIN xác nhận sau D2, có lý do, revision khớp, chưa có báo cáo hay bằng chứng giao/thu trái ngược. Giải phóng quyền no-show giữ nguyên reservation, kho và ngữ nghĩa quota hiện có. Pickup chính thức của túi thưởng cộng với xác nhận thực thu 0 đóng thẻ cũ và mở đúng một thẻ 0 dấu. Không có bù tiền, đổi tiền mặt hay hoàn phần dư.
- **L9, L16–L18.** VNVH là nguồn tài trợ. Correction sau khi đã tích ghi revision và đặt quyền bị ảnh hưởng vào review. Nếu quyền đã tiêu, vẫn lưu case mà không trừ dấu hay mở lại thẻ. Correction sau no-show có bằng chứng giao trái ngược khóa quyền, không tiêu nhầm một lượt giữ mới. Đóng giai đoạn tích dùng `ends_at` và giữ quyền chưa tiêu. `suspended` dừng tích và đổi mới trong tình huống khẩn cấp. Chốt ngày kết thúc và thực hiện thông báo trước theo quyết định vận hành. Không dùng một chiến dịch mới để phát thêm quyền khi khách còn quyền mở.
- **Kế toán L22.** Quy tắc dùng mức chi trả của túi bán thường cùng cửa hàng, giá và phiên bản thỏa thuận áp dụng tại lúc đặt. Snapshot giữ căn cứ, tham chiếu và mức chi trả ở reservation. Bàn giao chính thức và xác nhận số thực thu 0 ghi đúng một nghĩa vụ VNVH. Giá gross, discount, net và thực thu giữ ý nghĩa riêng. Dữ liệu thương mại thực chưa được cung cấp. Không có cơ chế tự chi tiền.

## Hợp đồng tích hợp Antigravity

### Thẻ khách

`GET /api/v2/me/loyalty` cùng origin, CUSTOMER session, không tham số. `200`, `Cache-Control: no-store`. Cờ tắt trả `404 {"error":{"code":"NOT_FOUND"}}`. Khách chưa đăng nhập trả `401 {"error":{"code":"UNAUTHENTICATED"}}`. Thiếu hồ sơ hoặc tài khoản vận hành bị từ chối. Thiếu hoặc sai dữ liệu từ RPC trả lỗi theo hợp đồng BFF.

```json
{
  "campaignId": "61100000-0000-4000-8000-000000000001",
  "cardId": "61400000-0000-4000-8000-000000000001",
  "cycle": 1,
  "stamps": 1,
  "stampsRequired": 3,
  "confirmedStamps": 1,
  "pendingStamps": 2,
  "displayedStamps": 3,
  "cardRevision": 4,
  "pendingSources": [{"sourceId":"61300000-0000-4000-8000-000000000001","slots":2}],
  "lastProvisionalRevocationAt": null,
  "earningOpen": true,
  "confirmationPending": true,
  "state": "earning",
  "reward": null,
  "updatedAt": "2026-11-30T08:00:00Z"
}
```

`stamps` giữ nghĩa đã xác nhận. Dùng `displayedStamps` để vẽ tổng, `pendingStamps` để phân biệt dấu tạm. Ba dấu có pending hiển thị “Đang chờ xác nhận”, chưa mở đổi thưởng. Với `inactive`, campaignId, cardId, cycle, cardRevision, reward và updatedAt là null, các số dấu bằng 0. Với campaign mới, cardId và revision có thể null đến khi phát sinh sự kiện. Các mốc 0/1/2 xác nhận có `state:"earning"`, `reward:null`. Mốc 3 xác nhận có `state:"complete"`, `reward:{id,state:"available"|"held"|"review_required",maxListedPriceVnd:39000}`. Khi `earningOpen:false`, quyền hợp lệ vẫn có thể đổi nếu DB cho phép. `held` không cho đặt thêm, `review_required` khóa đổi và giữ mọi liên kết reservation.

Chỉ animate dấu mới sau khi đã có snapshot trong cùng phiên, tuple `(cardId, cardRevision)` đổi, tiến độ hiển thị tăng và snapshot có nguồn pending mới. Khi một nguồn pending biến mất cùng lúc số xác nhận tăng, cập nhật kiểu dấu mà không phát lại animation. Khi `lastProvisionalRevocationAt` thay đổi, hiển thị điều chỉnh với thông báo “Dấu tạm đã được điều chỉnh sau đối soát”. Lần đọc đầu hoặc đổi `cardId` chỉ khởi tạo giao diện. Không dùng snapshot UI làm số dư.

Refetch khi vào My Reservations hoặc mở lại Dinner Ticket, khi focus/visibility quay lại, khi thao tác reservation thành công, và khoảng giãn 5/10/20 giây tối đa ba lần khi Dinner Ticket ở foreground trong cửa sổ nhận nếu người dùng đang chờ cập nhật. Dừng khi rời màn hình, ẩn trình duyệt hoặc hết ba lượt. Không cần Realtime hoặc gửi dữ liệu loyalty qua QR.

### Đổi thưởng, nhận hàng và đối soát

- `GET /api/v2/me/loyalty/eligible-bags?cursor=<bagId>` trả `{"items":[],"nextCursor":null}` nếu không có túi hợp lệ. Mỗi mục có `bagId, storeId, title, storeName, listedPriceVnd, stock, reservationClosesAt, pickupDay`. Bỏ cursor ở trang đầu. Chỉ liệt kê túi có điều khoản L22 đã xác minh. Tối đa 50 túi mỗi trang, danh sách chỉ mang tính tham khảo.
- `POST /api/v2/me/loyalty/redeem` với session, CSRF, `Idempotency-Key` và JSON `{"rewardId":"<uuid>","bagId":"<uuid>"}`. Trả cùng response đặt túi `{ok:true,reservation,replayed}`, 201 khi mới, 200 khi replay. `reservation.total_price` là gross. Trường `reward_pricing` có ví dụ `{"grossVnd":39000,"discountVnd":39000,"customerPayableVnd":0,"fundingSource":"VNVH","partnerSettlementVnd":null}`. GET lịch sử/chi tiết reservation cũng trả trường này cho túi thưởng. `409` gồm `REWARD_UNAVAILABLE`, `REWARD_PRICE_INELIGIBLE`, `REDEMPTION_DISABLED`, `REWARD_SETTLEMENT_UNAVAILABLE` và lỗi quota, stock, intake hoặc idempotency hiện có. Route ghi và danh sách túi yêu cầu cả cờ Loyalty và Reservations.
- `POST /api/v2/admin/reservations/:id/pickup` nhận thêm `fulfilledQuantity` 0–3 cho state confirmed. Đơn nhiều túi có lời xác nhận đầy đủ khi số này khớp quantity của reservation. `POST /api/v2/admin/reservations/:id/reward-no-show` nhận `{expectedRevision,reason}`, trả `{state:"no_show",releasedAt,replayed}`. 409 nếu stale hoặc bằng chứng mâu thuẫn. Chi tiết ADMIN có `rewardPricing` với giá hợp đồng và trạng thái nghĩa vụ cho vé thưởng. Báo cáo quầy, xác nhận số lượng và xử lý vé đang giữ hoạt động độc lập với cờ Loyalty. Role cửa hàng vẫn chỉ báo cáo, không gọi được các RPC ADMIN. Với reward, xác nhận payment `reconciled` với số thu 0 là xác nhận không thu tiền mặt.
- `POST /api/v2/admin/loyalty/rewards/:id/review` dùng CSRF, `Idempotency-Key` và `{expectedCardRevision,action,reason}`. Action là `keep_dispute` hoặc `clear_dispute`. Chỉ gỡ khóa quyền chưa dùng nếu mọi nguồn tích dấu hợp lệ trở lại và không có bằng chứng reward mâu thuẫn. Revision stale hoặc payload replay khác trả 409. Giữ lịch sử, số dấu và liên kết reservation.
- Email/Dinner Ticket hiển thị 0 ₫ phải trả cho reward và vẫn tách giá gross, giảm giá. Claim giữ cùng mã reservation và lease. Email và Cron mặc định OFF.

## Cài đặt và phục hồi

1. Backup và xác minh phục hồi trước hosted. Chạy `preflight.sql` ở đúng project, xác minh bản Reservation Core, PR05.3/D3, PR05.4 và Partner Publication, các ACL và installer `postgres`. `loyalty.sql` dùng một transaction. `post-install.sql` kiểm FORCE RLS, role, trigger và ACL từng RPC. Báo cáo số lượng chỉ truy vấn catalog hoặc bảng Loyalty.
2. Cài SQL trước BFF. Cờ Loyalty, Reservations và Reservation Email giữ OFF, Cron tắt. Campaign chưa seed; quyền đổi toàn cục không được mở khi thiếu thông tin thương mại. Kiểm tra nạp đúng BFF và frontend trước khi xin kích hoạt riêng.
3. Khi cần dừng, tạm dừng thao tác đang chạy và đặt campaign suspended bằng giao dịch được duyệt. Giữ truy cập, hủy, báo cáo và đối soát cho các vé đang giữ khi an toàn. Sau khi xử lý vé, có thể tắt BFF hoặc quay Worker về bản trước. Giữ catalog SQL khi đã có lịch sử. Không drop ledger, cột bằng chứng, report hay reservation sau khi dùng thực tế.
4. Native chạy trên PostgreSQL 17.12 loopback với dữ liệu tổng hợp, Auth mô phỏng, PR01–PR05.4, Partner Publication và EMAIL-02. Dùng `local/native.sql`, sau đó `bun --no-env-file local/concurrency.ts <psql> <port>` và `local/edges.sql`. Các script không gọi hosted.

[Hồ sơ phát hành L01.5](l01-commercial-release.md) ghi điều kiện riêng cho Core, Loyalty và email.
