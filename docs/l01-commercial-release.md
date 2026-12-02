# L01.5 — Cổng phát hành thương mại

Ứng viên trên `feat/l01-commercial-release` bắt đầu từ tích hợp `0cfeb612e9aafc5d609a04a52e24cb57a1576560`. Đã đối chiếu ancestry của baseline B01, frontend L01.4 và backend L01.3. Chọn SHA cuối của nhánh bằng `git rev-parse HEAD` rồi mới xin phê duyệt push hoặc triển khai.

## Phát hiện và thay đổi

- **P0 — Core phụ thuộc sai vào Loyalty.** Frontend tích hợp gửi số lượng giao trong luồng quầy và ADMIN. Cổng Loyalty tắt từng trả 404 cho hai thao tác này. BFF nay xử lý bằng chứng định lượng qua các RPC đã giới hạn quyền, độc lập với cờ Loyalty. Ứng viên tích hợp cần SQL bên dưới trước khi triển khai BFF. Bản core đã duyệt trước L01 có thể theo đường phát hành riêng.
- **P0 — Response Golden Ticket đầu tiên.** Bản trước có thể commit reservation nhưng thiếu `reward_pricing` ở response đầu tiên, dẫn đến BFF báo lỗi. Response 201, replay 200 và đọc lại vé cùng dùng dữ liệu đã lưu. ADMIN điền trước 0 và khóa trường thực thu cho vé thưởng. CSDL từ chối thực thu dương.
- **P0 — Nghĩa vụ L22.** Nguồn có sẵn là giá cam kết và revision số tiền thực thu từ đối soát. Chúng không chứa thỏa thuận, bảng giá chi trả thông thường hay công thức tính khoản đối tác được hưởng. Hiện chưa có dữ liệu thương mại đủ để mở đổi thưởng.
- **P0 — Tranh chấp.** Đã thêm thao tác ADMIN có lý do, revision, idempotency và lịch sử bất biến. Chỉ gỡ tranh chấp trên quyền chưa dùng khi nguồn tích dấu đã hợp lệ trở lại và lịch sử reward không có mâu thuẫn về bàn giao/thu tiền. Vụ đã dùng quyền hoặc có bằng chứng mâu thuẫn giữ khóa và dùng `keep_dispute` để ghi nhận xử lý tiếp. Giữ nguyên khoản đã ghi nhận.
- **P1 — Email và giao diện.** Claim EMAIL-02 và renderer nhận snapshot gross/discount/net cho Golden Ticket. Mẫu đặt túi trả tiền giữ nguyên. Admin phân biệt mức dự kiến theo thỏa thuận với nghĩa vụ đã ghi nhận. My Reservations hiển thị cả lần thu hồi dấu tạm đầu tiên sau khi đã tải thẻ. Tích dấu vẫn cập nhật khi refetch, chưa đo độ trễ trên mạng thật.
- **Kiểm tra chính sách.** Nguồn và kiểm thử hiện có bao phủ cơ chế L1–L20. L21 đã được đối chiếu. Xử lý dấu tạm khi thu dư vẫn chờ quyết định riêng trước khi mở Loyalty. L22 áp dụng theo phần dưới.

## Dữ liệu cần duyệt cho L22

Cho từng cửa hàng và mức giá niêm yết áp dụng, PO cung cấp mã phiên bản thỏa thuận, điều khoản hoặc nguồn bảng giá bán thường, mức chi trả VND tương ứng, thời điểm hiệu lực/bắt đầu và hết hạn nếu có, cùng người xác minh. Nguồn triển khai hiện hỗ trợ **mức VND chính xác theo từng cửa hàng và mức giá bán thường**. Nếu thỏa thuận thực dùng công thức khác hoặc thêm chiều phân loại, cần duyệt cách ánh xạ riêng trước khi nạp dữ liệu. Phiên bản mới nhất có hiệu lực tại thời điểm đặt phải đã được xác minh và chưa hết hạn. Thiếu bậc giá hoặc điều khoản trả lỗi có cấu trúc và rollback toàn bộ đặt túi thưởng.

CSDL lưu tham chiếu, căn cứ và mức đối tác cùng reservation. Khi giao chính thức và xác nhận khách trả 0, mỗi reservation thưởng ghi một dòng nghĩa vụ bất biến. Hủy/no-show giữ audit và không phát sinh nghĩa vụ. Dòng nghĩa vụ là bằng chứng để đối chiếu vận hành, không tự thực hiện chi tiền. Mức hợp đồng và tham chiếu chỉ cung cấp cho ADMIN. Không nạp bản ghi minh họa vào Staging hay Production.

## Hai hồ sơ phát hành

- **A — Core trả tiền.** Customer Auth, Authorization RPC, Pickup và Admin Lite theo cấu hình đã duyệt. Loyalty, campaign, Email, Cron OFF. Bằng chứng local cho phép xin phê duyệt kiểm thử Staging. Chỉ bật Reservations để chạy smoke có phê duyệt sau khi schema, backup/restore và kiểm tra với intake đóng đã đạt. Thiếu thỏa thuận Loyalty không chặn hồ sơ A.
- **B — Rescue Club.** Chỉ sau A, có điều khoản L22 xác minh cho catalog pilot, ngày chiến dịch/phạm vi đã duyệt, thao tác tranh chấp/no-show được bàn giao và thử nghiệm hosted đạt. Mở riêng DB campaign và cờ BFF. Email/Cron giữ OFF đến khi cổng email độc lập đạt.

## Staging Core, sau phê duyệt riêng

Hồ sơ Staging riêng tư vẫn là mặc định. Quy trình phát hành công khai PB01 dùng [runbook Public Beta](pb01-public-beta.md) và giữ Reservations OFF ở bản đầu.

1. Xác minh Worker vnvh-staging, project hcwojuuunylyevedibsw, origin https://staging.vuangonvuahoi.id.vn và Access trên custom domain lẫn workers.dev. Ghi SHA/Worker version đang phục vụ, các cờ thực tế, vé còn đang xử lý và outbox. Đối chiếu BFF_BAG_IMAGES_ENABLED đang dùng với biến cùng tên trên GitHub để giữ đúng cấu hình B01. Kiểm tra quyền installer và phụ thuộc theo thứ tự PR01 → PR02 → PR05.1 → Reservation Core → Pickup → Admin Lite → D3 → Partner Publication → EMAIL-02; kiểm B01 khi ảnh đang bật.
2. Dùng kết nối Staging đã xác minh qua TLS verify-full để chạy supabase/staging/l01-loyalty/review/preflight.sql với psql -X -v ON_ERROR_STOP=1. Trước khi cài, tạo backup custom mới bằng pg_dump trong cửa sổ dữ liệu ổn định và lưu ngoài Git trên ổ mã hóa, ACL giới hạn. Giữ manifest schema, data, roles/membership, ownership và ACL thuộc phạm vi ảnh hưởng. Lưu SHA-256 và kiểm mục lục bằng pg_restore --list. Khôi phục vào PostgreSQL 17 cô lập trên loopback có chặn kết nối ra ngoài, dùng pg_restore --exit-on-error --single-transaction. Đối chiếu schema, số đếm, kho/quota, reservation, pickup, đối soát, outbox và grants ADMIN. Ghi riêng phần Auth/Storage hoặc cấu hình managed chưa khôi phục được. Backup B01 cũ không thay thế lần xác minh này.
3. Kiểm tra SHA-256 của supabase/staging/l01-loyalty/review/loyalty.sql khớp e2397f80bd4f5464ef5fffff71448a46d35a65423bd7fb8f0e818b8abbf8a075. Nếu SQL ứng viên chưa cài và preflight đạt, chạy đúng file một lần bằng psql -X -v ON_ERROR_STOP=1 với transaction sẵn có. Sau COMMIT chạy post-install.sql; kiểm ACL, RLS, trigger và việc chưa seed campaign/ledger. Nếu đã cài đúng ứng viên, dùng post-install.sql. Khi COMMIT mơ hồ, tra catalog trước khi cân nhắc chạy lại.
4. Chỉ dispatch VNVH Controlled Staging Deploy từ refs/heads/main sau khi workflow mới đã được tích hợp theo phê duyệt riêng. commit_sha phải là SHA 40 ký tự có ba job PASS cùng một CI run và thuộc ref phát hành tin cậy theo workflow. confirm_target=vnvh-staging, baseline_sha là SHA Worker thực tế vừa xác minh nếu có, rollback_version_id để trống. Chạy kiểm tra HTTPS, same-origin/cookie/CSRF, CUSTOMER/ADMIN, catalog và B01 với enable_staging_reservations=false (mặc định). Dùng allow_protected_deploy=true sau review cho release này.
5. Sau phê duyệt mở smoke, dispatch lại cùng SHA với enable_staging_reservations=true và allow_protected_deploy=true. Bước build chuyển cờ đã xác thực vào config. Job deploy kiểm tra độc lập giá trị trong artifact cùng checksum. Ghi lại version ID của cả lần OFF và ON vì cùng SHA có thể tạo hai version. Loyalty, campaign, email và Cron vẫn OFF. Dùng fixture tổng hợp được duyệt để kiểm OTP → đặt túi trả tiền → kiểm tồn/quota → vé và quét QR/PIN → báo cáo số lượng → đối soát chính thức hoặc hủy. Đọc lại trạng thái DB và API. Khi kết thúc, đóng intake và chỉ tắt Reservations khi không còn vé cần phục vụ.
6. Nếu cần rollback Worker sau phê duyệt, giữ enable_staging_reservations=false và truyền rollback_version_id đã ghi, cùng các input định danh bắt buộc. Workflow rollback trỏ về version cũ nên phải kiểm cờ của version đó trước, nhất là nếu còn vé cần truy cập. Rollback Worker giữ nguyên lịch sử SQL và dữ liệu. Luồng B chỉ thực hiện sau khi có điều khoản L22 và phê duyệt riêng.

### Tạm dừng nhận đơn an toàn

ADMIN đặt intake của từng túi đang mở thành paused bằng màn hình vận hành hiện có hoặc POST /api/v2/admin/bags/:id/intake với body {"state":"paused"}, session ADMIN và CSRF. Đọc lại catalog, xác nhận túi paused và không nhận đặt mới. Giữ Reservations, Pickup, Customer Auth và Admin Lite ON cho đến khi đã xử lý vé: khách vẫn tra vé/hủy trong điều kiện đã duyệt, cửa hàng vẫn báo cáo pickup và ADMIN vẫn đối soát. Tắt Reservations hoặc rollback về version có Reservations OFF sẽ ảnh hưởng cả route tra cứu và hủy, nên chỉ thực hiện khi không còn vé cần phục vụ hoặc đã có phương án phục vụ được duyệt. Khi mở lại dùng state open cho túi còn đủ điều kiện.

## Production

**NO-GO hiện tại.** Code `validateConfig` chỉ cho `development` và `staging` và duy trì Production denylist. Repository có workflow Staging, chưa có bằng chứng runtime Production được duyệt. Không lấy credential hay dữ liệu khách Staging sang.

Trước khi xin GO, PO cần xác nhận Worker, project, domain và cấu hình target policy Production riêng được review và phê duyệt. Xác minh HTTPS, same-origin, secure cookie/CSRF, Auth OTP/ADMIN/PR02, catalog ACTIVE, private Storage và các khóa tách môi trường. Cần `BFF_SESSION_KEY`, `BFF_SUPABASE_PUBLISHABLE_KEY`, `BFF_PICKUP_CRYPTO_KEY`, `BFF_PICKUP_SUPABASE_SECRET_KEY`, thêm `BFF_BAG_IMAGE_SUPABASE_SECRET_KEY` nếu dùng ảnh. Email cần credential/email sender riêng nếu bật. Giữ customer data/QR/PIN ngoài log. Đối chiếu schema và backup/restore đã diễn tập, lịch pilot, người trực, phiên bản rollback, theo dõi lỗi/stock/reconciliation. Chạy đúng SHA qua CI, kiểm artifact, cài schema theo thứ tự rồi smoke HTTPS với tài khoản thử đã duyệt trước khi mở intake. Production config/deploy/flags cần phê duyệt riêng.

Khi dừng tiếp nhận, pause qua operation hiện có từng túi. Giữ truy cập vé, hủy, pickup và ADMIN để giải quyết vé đang có. Với Loyalty đặt `suspended=true` trước khi tắt cờ cho khách, giữ RPC no-show/review bảo vệ bằng ADMIN. Quay lại Worker đúng phiên bản đã ghi khi cần. Bảo toàn ledger, phiên bản điều khoản, các dòng nghĩa vụ và mọi revision. Khôi phục dữ liệu chỉ theo quy trình backup đã chứng minh.

## Bằng chứng của ứng viên

- PostgreSQL 17.12 trên loopback. Cụm sạch chạy preflight, migration hợp nhất và post-install theo đúng thứ tự phụ thuộc, gồm D3 và EMAIL-02. 62 kiểm tra SQL và 5 nhóm đồng thời qua. Đã xác nhận tranh túi cuối, hai lần đổi cùng quyền, báo cáo/đối soát đồng thời và đúng một nghĩa vụ L22 với thực thu khách 0.
- 73 Vitest tập trung và 3 Playwright fixture qua. Bài mobile kiểm tra tải số dấu từ API fixture và 3/3 còn chờ không hiển thị CTA đổi. TypeScript và Cloudflare build qua. Artifact tạo tại máy giữ Reservations, Loyalty, email và Cron OFF.
- SQL SHA-256 là e2397f80bd4f5464ef5fffff71448a46d35a65423bd7fb8f0e818b8abbf8a075. PostgreSQL sử dụng Auth mô phỏng. Vitest BFF và Playwright dùng upstream/ứng dụng fixture. Chưa chạy browser → Worker → Supabase Auth/PostgREST managed cùng một luồng, email thật, CI đầy đủ hay hosted smoke.
