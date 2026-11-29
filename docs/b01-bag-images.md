# B01-BE — Ảnh chính của túi cứu hộ

## Hiện trạng và phạm vi

Baseline tích hợp `aa1a77848814c15e91f0be13c877b4f93e209bc9`. Hai worktree frontend và backend cùng trỏ về kho `nhaiiz/screenshot-perfect`. SQL ứng viên nằm dưới `supabase/staging/b01-media/`, ngoài thư mục migration do Lovable quản lý.

SQL PR01 khai báo `public.rescue_bags` dưới quyền sở hữu `postgres`, có RLS và chưa có trường ảnh. PR05.4 đã có tạo nháp; PR05.2 xử lý xuất bản, lịch và tồn kho. Partner Lifecycle lọc cửa hàng ACTIVE và túi có lịch ở catalog. Client hiện dùng ảnh tĩnh theo nhóm trong `checkout.ts` và có cache danh mục 120 giây. Chưa có cấu hình bucket ảnh túi trong các tệp đã duyệt. Ownership, catalog và policy Storage thực tế của Staging phải được đối chiếu trước khi cài.

## Hợp đồng bàn giao Antigravity

| Thao tác | Request | Response |
| --- | --- | --- |
| Đọc ảnh hiện tại | `GET /api/v2/admin/bags/{bagId}/image` | `200 { "id": "<uuid>", "imageVersion": null, "image_url": null }` khi chưa gắn ảnh. |
| Gắn hoặc thay ảnh | `PUT /api/v2/admin/bags/{bagId}/image`, body nhị phân chính là file, không dùng JSON hay multipart. | `200 { "id": "<uuid>", "imageVersion": "<64 ký tự hex>", "image_url": "/api/v2/catalog/bags/<uuid>/image?v=<version>" }`. |
| Lấy ảnh khách | `GET /api/v2/catalog/bags/{bagId}/image?v={imageVersion}` | `200 image/webp` khi túi còn công khai và phiên bản là ảnh hiện tại. |
| Đọc catalog | `GET /api/v2/catalog/bags` | Mỗi item có thêm `image_url: string | null` khi media bật. Khi media tắt, trường vắng mặt. |

Admin cần cookie phiên ADMIN hiện hữu và `admin.operations`. PUT cần `X-CSRF-Token` lấy từ luồng phiên Admin hiện hữu, `Content-Type: image/jpeg`, `image/png` hoặc `image/webp`, và `If-Match: "none"` nếu chưa có ảnh hoặc `If-Match: "<64 ký tự hex>"` của ảnh đang gắn. Request dùng cùng origin.

```ts
const response = await fetch(`/api/v2/admin/bags/${bagId}/image`, {
  method: "PUT",
  credentials: "same-origin",
  headers: {
    "Content-Type": file.type,
    "X-CSRF-Token": csrfToken,
    "If-Match": `"${imageVersion ?? "none"}"`,
  },
  body: file,
});
```

- Tạo nháp bằng `POST /api/v2/admin/bags` hiện tại. Dùng UUID trả về để PUT ảnh, rồi gọi `/publish` như trước. Frontend có thể xem file cục bộ trước upload và dùng `preview_url` sau khi lưu. URL công khai chỉ có ảnh khi túi đủ điều kiện hiển thị.
- Với túi đang có ảnh, GET metadata trước khi thay. Retry cùng file và phiên bản cũ an toàn nếu ảnh mong muốn đã là ảnh hiện tại. Khi có `409 BAG_IMAGE_CONFLICT`, tải lại metadata để xác nhận ảnh hiện tại trước khi sửa tiếp. Giữ ảnh cũ trong UI nếu upload lỗi.
- `400 BAD_REQUEST` cho header hoặc query sai, `400 INVALID_IMAGE` nếu body không đọc được, `401 UNAUTHENTICATED` nếu thiếu phiên Admin, `403 FORBIDDEN` hoặc `CSRF_REJECTED` nếu thiếu quyền hoặc CSRF sai. `404 NOT_FOUND` khi túi không tồn tại, media tắt, túi chưa công khai hoặc phiên bản ảnh không còn hiệu lực. `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_IMAGE_TYPE`, `422 INVALID_IMAGE` hoặc `IMAGE_DIMENSIONS_UNSUPPORTED` cho tệp không hợp lệ. `502/503 BAG_IMAGE_UNAVAILABLE` khi dịch vụ ảnh hoặc cấu hình gặp lỗi.
- Chỉ nhận đường dẫn ảnh tương đối từ BFF. Tái dùng cùng URL cho thẻ túi, detail và transition. Khi trường thiếu, null hoặc ảnh lỗi, dùng ảnh danh mục hiện tại. Sau PUT thành công, làm mới catalog hoặc bỏ bản cache liên quan. Nếu một URL cũ trả 404, frontend có thể làm mới item một lần rồi dùng fallback. Image response dùng `no-store`; URL đổi theo nội dung nên thay ảnh không cần build. Việc xem ảnh cũ đã tải xuống nằm ngoài khả năng thu hồi của BFF.
- Reservation OFF vẫn đọc catalog như cũ. BFF trả fallback null nếu truy vấn riêng cho metadata ảnh gặp lỗi. Frontend cần triển khai nối trường `image_url`; PR này chỉ chuẩn bị hợp đồng và backend.

### Khả năng quản lý ảnh và ảnh xem trước của ADMIN

- `GET /api/v2/admin/bags/image-capabilities` trả `200 { "enabled": true }` khi cả `BFF_ADMIN_LITE_ENABLED` và `BFF_BAG_IMAGES_ENABLED` bằng chuỗi `"true"`. Nếu một cờ tắt hoặc thiếu thì ADMIN vẫn nhận `200 { "enabled": false }`. Endpoint dùng cookie ADMIN cùng origin, kiểm tra `admin.operations` và trả `Cache-Control: no-store`. Đây là trạng thái cờ hiệu lực. Kết nối bucket hoặc RPC được kiểm tra khi thao tác ảnh.
- `GET` metadata và `PUT` upload trả thêm `preview_url: string | null`. Dùng URL này làm `src` ảnh trong màn hình ADMIN ngay sau upload và sau khi mở lại một nháp đã lưu. `image_url` tiếp tục dùng cho catalog công khai và có thể trả 404 khi túi chưa xuất bản.
- `GET /api/v2/admin/bags/{bagId}/image/preview?v={imageVersion}` trả `200 image/webp` với `Cache-Control: private, no-store`. Request cần cookie ADMIN cùng origin và quyền `admin.operations`. GET xem trước và GET khả năng quản lý ảnh chỉ đọc nên không yêu cầu CSRF. PUT tiếp tục yêu cầu CSRF và `If-Match`.
- Preview trả `404` nếu túi hoặc phiên bản không còn phù hợp, túi chưa có ảnh, hay một trong hai cờ tắt. Catalog vẫn từ chối ảnh nháp. Khách và CUSTOMER nhận `401` khi gọi endpoint ADMIN đang khả dụng. Phiên ADMIN thiếu quyền nhận `403`.
- Antigravity gọi endpoint capabilities khi vào luồng quản lý túi và hiển thị điều khiển ảnh khi `enabled === true`. Phân biệt `enabled: false` với lỗi HTTP hoặc lỗi mạng. Khi preview cũ trả 404 sau thay ảnh, đọc lại metadata để lấy URL phiên bản mới.

## Lưu trữ và xác thực

Một bucket **private** `rescue-bag-images` ở mỗi Supabase project, giới hạn 5 MiB và MIME lưu trữ `image/webp`. BFF kiểm tra header, đọc stream có giới hạn, đối chiếu chữ ký và cấu trúc container, kiểm tra chiều không quá 4.096 px và tổng không quá 4.000.000 pixel trước giải mã. Chấp nhận ảnh tĩnh JPEG/PNG/WebP, giải mã cục bộ qua Photon WASM, thu nhỏ cạnh lớn nhất tối đa 1.600 px, rồi mã hóa lại WebP. Không sao chép EXIF/GPS từ container nguồn. Hướng EXIF và profile màu nguồn không được giữ nguyên. Việc xử lý không xác định được nội dung cá nhân hiện diện trong pixel; chỉ dùng ảnh món ăn đã được phép công bố.

Object có đường dẫn `{bag_uuid}/{sha256_webp}.webp`, ghi với `x-upsert:false`. Nếu upload trùng, BFF đọc lại object riêng tư và so hash trước khi gắn. RPC khóa hàng và chỉ cập nhật `image_path` nếu ảnh hiện tại khớp phiên bản kỳ vọng. Upload lỗi hoặc cập nhật lỗi giữ liên kết đang phục vụ. Upload thành công rồi cập nhật lỗi có thể để lại object chưa được gắn. Dừng các lượt ghi và đối chiếu tham chiếu hiện tại cùng các tham chiếu cần giữ trước khi có đợt dọn riêng qua Storage API. Không tự xóa object bị thay hoặc object còn tham chiếu.

BFF xác minh quyền ADMIN trước khi gọi RPC dịch vụ. RPC cố định `search_path`, giả định cài bởi chính owner của bảng PR01 có RLS không FORCE và chỉ cấp EXECUTE cho `service_role`. Trình duyệt chỉ đọc projection công khai có `id` và `image_path`; BFF trả URL của chính nó và kiểm tra lại tính công khai mỗi lần tải ảnh. Không mở quyền Storage cho `anon` hay `authenticated`. Khóa `BFF_BAG_IMAGE_SUPABASE_SECRET_KEY` chỉ đặt trong Worker runtime, gửi qua `apikey` tới đúng project Supabase đã được target policy cho phép. Khóa Supabase dạng này có quyền dịch vụ trên project; phải bảo vệ như các runtime secret hiện có.

## Trình tự phát hành và quay lui

1. Sau phê duyệt riêng, kiểm tra Dashboard Staging ref `hcwojuuunylyevedibsw`, owner/RLS/ACL của `public.rescue_bags`, Partner Lifecycle và view lịch. Kiểm tra `pg_policies` của `storage.objects` để xác nhận policy hiện hữu không cho anon/CUSTOMER đọc, liệt kê hoặc ghi bucket này. Nếu có policy rộng, dừng và duyệt chỉnh policy riêng trước khi cấu hình bucket.
2. Cài `review/bag-images.sql` bằng installer chính là owner bảng, với `ON_ERROR_STOP`. Chuẩn bị bucket private và runtime secret đúng project. Duy trì `BFF_BAG_IMAGES_ENABLED=false` cho đến khi release Staging và cấu hình được duyệt.
3. Khi có bản tích hợp frontend và phê duyệt bật media, bật duy nhất `BFF_BAG_IMAGES_ENABLED` trong phạm vi B01, giữ cờ Reservation/email hiện hữu. Xác minh trên một túi nháp tổng hợp, sau đó kiểm tra URL còn hoạt động sau xuất bản, đổi phiên bản khi thay, ảnh cũ bị 404 và luồng catalog tiếp tục khi Reservation OFF. Kiểm tra trực tiếp Storage không cho khách đọc/list/ghi và đo CPU upload trên gói Worker hiện hữu với ảnh gần giới hạn.
4. Khi xảy ra hồi quy, tắt cờ media trước để catalog quay về fallback. Nếu cần lùi schema, lưu ánh xạ `id, image_path` ở vị trí bảo vệ rồi chạy `review/rollback.sql` với phê duyệt riêng. SQL bỏ view, RPC và cột mới, giữ object riêng tư và lịch sử đặt hàng. Hạ phiên bản Worker qua quy trình release hiện có nếu cần. Việc phục hồi liên kết sau khi bỏ cột cần ánh xạ đã lưu.

SQL fixture `local/native.sql` chỉ dùng trên một PostgreSQL mới, cục bộ và dùng một lần. Kiểm tra local với runtime và fixture cô lập không xác minh quyền hosted, khả năng dùng secret với Storage gateway hay giới hạn CPU thực tế.
