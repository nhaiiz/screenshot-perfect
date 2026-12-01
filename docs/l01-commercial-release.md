# L01.5 — Cổng phát hành thương mại

Ứng viên trên `feat/l01-commercial-release` bắt đầu từ tích hợp `0cfeb612e9aafc5d609a04a52e24cb57a1576560`. Đã đối chiếu ancestry của baseline B01, frontend L01.4 và backend L01.3. Chọn SHA cuối của nhánh bằng `git rev-parse HEAD` rồi mới xin phê duyệt push hoặc triển khai.

## Phát hiện và thay đổi

- **P0 — Core phụ thuộc sai vào Loyalty.** Frontend tích hợp gửi số lượng giao trong luồng quầy và ADMIN. Cổng Loyalty tắt từng trả 404 cho hai thao tác này. BFF nay xử lý bằng chứng định lượng qua các RPC đã giới hạn quyền, độc lập với cờ Loyalty. Ứng viên tích hợp cần SQL bên dưới trước khi triển khai BFF. Bản core đã duyệt trước L01 có thể theo đường phát hành riêng.
- **P0 — Response Golden Ticket đầu tiên.** Bản trước có thể commit reservation nhưng thiếu `reward_pricing` ở response đầu tiên, dẫn đến BFF báo lỗi. Response 201, replay 200 và đọc lại vé cùng dùng dữ liệu đã lưu. ADMIN điền trước 0 và khóa trường thực thu cho vé thưởng. CSDL từ chối thực thu dương.
- **P0 — Nghĩa vụ L22.** Nguồn có sẵn là giá cam kết và revision số tiền thực thu từ đối soát. Chúng không chứa thỏa thuận, bảng giá chi trả thông thường hay công thức tính khoản đối tác được hưởng. Hiện chưa có dữ liệu thương mại đủ để mở đổi thưởng.
- **P0 — Tranh chấp.** Đã thêm thao tác ADMIN có lý do, revision, idempotency và lịch sử bất biến. Chỉ gỡ tranh chấp trên quyền chưa dùng khi nguồn tích dấu đã hợp lệ trở lại và lịch sử reward không có mâu thuẫn về bàn giao/thu tiền. Vụ đã dùng quyền hoặc có bằng chứng mâu thuẫn giữ khóa và dùng `keep_dispute` để ghi nhận xử lý tiếp. Giữ nguyên khoản đã ghi nhận.
- **P1 — Email và giao diện.** Claim EMAIL-02 và renderer nhận snapshot gross/discount/net cho Golden Ticket. Mẫu đặt túi trả tiền giữ nguyên. Admin phân biệt mức dự kiến theo thỏa thuận với nghĩa vụ đã ghi nhận. My Reservations hiển thị cả lần thu hồi dấu tạm đầu tiên sau khi đã tải thẻ. Tích dấu vẫn cập nhật khi refetch, chưa đo độ trễ trên mạng thật.
- **Kiểm tra chính sách.** Nguồn và kiểm thử hiện có bao phủ cơ chế L1–L20. Yêu cầu L21 được nhắc tới nhưng chưa tìm thấy nội dung phê duyệt để đối chiếu độc lập. L22 áp dụng theo phần dưới.

## Dữ liệu cần duyệt cho L22

Cho từng cửa hàng và mức giá niêm yết áp dụng, PO cung cấp mã phiên bản thỏa thuận, điều khoản hoặc nguồn bảng giá bán thường, mức chi trả VND tương ứng, thời điểm hiệu lực/bắt đầu và hết hạn nếu có, cùng người xác minh. Nguồn triển khai hiện hỗ trợ **mức VND chính xác theo từng cửa hàng và mức giá bán thường**. Nếu thỏa thuận thực dùng công thức khác hoặc thêm chiều phân loại, cần duyệt cách ánh xạ riêng trước khi nạp dữ liệu. Phiên bản mới nhất có hiệu lực tại thời điểm đặt phải đã được xác minh và chưa hết hạn. Thiếu bậc giá hoặc điều khoản trả lỗi có cấu trúc và rollback toàn bộ đặt túi thưởng.

CSDL lưu tham chiếu, căn cứ và mức đối tác cùng reservation. Khi giao chính thức và xác nhận khách trả 0, mỗi reservation thưởng ghi một dòng nghĩa vụ bất biến. Hủy/no-show giữ audit và không phát sinh nghĩa vụ. Dòng nghĩa vụ là bằng chứng để đối chiếu vận hành, không tự thực hiện chi tiền. Mức hợp đồng và tham chiếu chỉ cung cấp cho ADMIN. Không nạp bản ghi minh họa vào Staging hay Production.

## Hai hồ sơ phát hành

- **A — Core trả tiền.** Customer Auth, Authorization RPC, Pickup và Admin Lite theo cấu hình đã duyệt. Loyalty, campaign, Email, Cron OFF. Bằng chứng local cho phép xin phê duyệt kiểm thử Staging. Bật Reservations chỉ sau khi schema và luồng OTP → đặt trả tiền → QR → đối soát đã qua bài thử được phê duyệt. Thiếu thỏa thuận Loyalty không chặn hồ sơ A.
- **B — Rescue Club.** Chỉ sau A, có điều khoản L22 xác minh cho catalog pilot, ngày chiến dịch/phạm vi đã duyệt, thao tác tranh chấp/no-show được bàn giao và thử nghiệm hosted đạt. Mở riêng DB campaign và cờ BFF. Email/Cron giữ OFF đến khi cổng email độc lập đạt.

## Staging, sau phê duyệt riêng

1. Chốt SHA cuối, đẩy nhánh, yêu cầu ba job bắt buộc của VNVH CI PASS cùng một run cho đúng SHA. Đối chiếu artifact Worker, flags và checksum SQL. Workflow hiện kiểm tra target Staging, SHA, CI và artifact. Artifact kiểm thử đặt Reservations, Loyalty, Email và Cron OFF.
2. Xác minh target `hcwojuuunylyevedibsw`, Worker `vnvh-staging`, origin `https://staging.vuangonvuahoi.id.vn` và quyền Access/tester hiện hành. Ghi phiên bản Worker, cấu hình, vé đang mở, outbox và căn cứ backup/khôi phục. Kiểm tra schema PR01 → PR02 → PR05.1 → Reservation Core → Pickup → Admin Lite, D3, Partner Publication, EMAIL-02 và B01 nếu dùng ảnh. Cài SQL ứng viên đúng một lần theo transaction sau preflight. Giữ COMMIT và kiểm ngay post-install, bao gồm ACL claim email và số lịch sử seed bằng 0. Khi trạng thái COMMIT mơ hồ, xem catalog trước khi cân nhắc chạy lại.
3. Phát hành đúng SHA với cờ đóng, giữ secret và session hiện tại. Xác minh HTTP/cookie/origin, CUSTOMER/ADMIN, public catalog và các route tắt. Sau phê duyệt thử core, dùng một fixture tổng hợp qua trình duyệt/điện thoại thật. Đối chiếu reservation, stock/quota, QR/PIN, số giao, pickup chính thức và thực thu. Hủy/quay lại baseline khi không còn vé cần phục vụ.
4. Sau khi có điều khoản L22 và phê duyệt riêng cho B, chỉ thử một quyền thưởng rồi kiểm tra đúng một dấu nguồn, một quyền, một reservation và một dòng nghĩa vụ, hoặc no-show không có nghĩa vụ. Không dùng thỏa thuận thử để mở cho khách thật.

## Production

**NO-GO hiện tại.** Code `validateConfig` chỉ cho `development` và `staging` và duy trì Production denylist. Repository có workflow Staging, chưa có bằng chứng runtime Production được duyệt. Không lấy credential hay dữ liệu khách Staging sang.

Trước khi xin GO, PO cần xác nhận Worker, project, domain và cấu hình target policy Production riêng được review và phê duyệt. Xác minh HTTPS, same-origin, secure cookie/CSRF, Auth OTP/ADMIN/PR02, catalog ACTIVE, private Storage và các khóa tách môi trường. Cần `BFF_SESSION_KEY`, `BFF_SUPABASE_PUBLISHABLE_KEY`, `BFF_PICKUP_CRYPTO_KEY`, `BFF_PICKUP_SUPABASE_SECRET_KEY`, thêm `BFF_BAG_IMAGE_SUPABASE_SECRET_KEY` nếu dùng ảnh. Email cần credential/email sender riêng nếu bật. Giữ customer data/QR/PIN ngoài log. Đối chiếu schema và backup/restore đã diễn tập, lịch pilot, người trực, phiên bản rollback, theo dõi lỗi/stock/reconciliation. Chạy đúng SHA qua CI, kiểm artifact, cài schema theo thứ tự rồi smoke HTTPS với tài khoản thử đã duyệt trước khi mở intake. Production config/deploy/flags cần phê duyệt riêng.

Khi dừng tiếp nhận, pause qua operation hiện có từng túi. Giữ truy cập vé, hủy, pickup và ADMIN để giải quyết vé đang có. Với Loyalty đặt `suspended=true` trước khi tắt cờ cho khách, giữ RPC no-show/review bảo vệ bằng ADMIN. Quay lại Worker đúng phiên bản đã ghi khi cần. Bảo toàn ledger, phiên bản điều khoản, các dòng nghĩa vụ và mọi revision. Khôi phục dữ liệu chỉ theo quy trình backup đã chứng minh.

## Bằng chứng của ứng viên

- PostgreSQL 17.12 trên loopback. Cụm sạch chạy preflight, migration hợp nhất và post-install theo đúng thứ tự phụ thuộc, gồm D3 và EMAIL-02. 62 kiểm tra SQL và 5 nhóm đồng thời qua. Đã xác nhận tranh túi cuối, hai lần đổi cùng quyền, báo cáo/đối soát đồng thời và đúng một nghĩa vụ L22 với thực thu khách 0.
- 73 Vitest tập trung và 3 Playwright fixture qua. Bài mobile kiểm tra tải số dấu từ API fixture và 3/3 còn chờ không hiển thị CTA đổi. TypeScript và Cloudflare build qua. Artifact tạo tại máy giữ Reservations, Loyalty, email và Cron OFF.
- SQL SHA-256 là e2397f80bd4f5464ef5fffff71448a46d35a65423bd7fb8f0e818b8abbf8a075. PostgreSQL sử dụng Auth mô phỏng. Vitest BFF và Playwright dùng upstream/ứng dụng fixture. Chưa chạy browser → Worker → Supabase Auth/PostgREST managed cùng một luồng, email thật, CI đầy đủ hay hosted smoke.
