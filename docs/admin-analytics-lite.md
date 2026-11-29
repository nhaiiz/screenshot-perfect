# VNVH — Admin Analytics Lite (Track A03-FE)

Tài liệu thiết kế frontend và hợp đồng BFF đề xuất cho tab **Phân tích (`analytics`)** trong cổng Quản trị VNVH (`/_admin/admin`).

## 1. Kiến trúc UI & Danh sách Component

- **Điều hướng:** Thêm tab thứ 6 `Phân tích` (`id: "analytics"`) vào [admin-workspace.tsx](file:///c:/Users/hai/screenshot-perfect-a01/src/components/marketplace-lite/admin-workspace.tsx), bảo toàn nguyên 5 tab hiện có (`overview`, `stores`, `bags`, `reservations`, `verify_pickup`) và guard `/_admin` ([_admin.tsx](file:///c:/Users/hai/screenshot-perfect-a01/src/routes/_admin.tsx)).
- **Component chính:** [admin-analytics.tsx](file:///c:/Users/hai/screenshot-perfect-a01/src/components/marketplace-lite/admin-analytics.tsx) sử dụng hệ thống token VNVH (`#FFFFFF`, `#F7F8F7`, `#E8E8E8`, `#182420`, `#E55A2B`, `#C3441B`) và biểu đồ `ChartContainer` / `AreaChart` từ [chart.tsx](file:///c:/Users/hai/screenshot-perfect-a01/src/components/ui/chart.tsx).
- **Bộ lọc dùng chung:** Khoảng ngày (`today`, `7d`, `14d`, `30d` mặc định, `90d` theo `Asia/Ho_Chi_Minh`) + Môi trường (`all` mặc định, `staging`, `production`) + nút `Làm mới` thủ công (không polling) + nút mở PostHog Project `760712` (`https://us.posthog.com/project/760712`).

## 2. Hợp đồng Backend BFF đề xuất (`GET /api/v2/admin/analytics/overview`)

- **Request:** `GET /api/v2/admin/analytics/overview?range=30d&env=all` (chỉ chạy sau session Admin hợp lệ).
- **Schema:** Định nghĩa đầy đủ trong [admin-analytics-api.ts](file:///c:/Users/hai/screenshot-perfect-a01/src/lib/marketplace/admin-analytics-api.ts) gồm `meta` (`generatedAt`, `stale`, `cacheTtlSeconds: 300`, `reservationsEnabled`), `trafficOverview`, `trafficTrends`, `acquisition`, `conversion` (`customerFunnel`, `engagementFunnel`), `performance` (`topProducts`, `topStores`), `retention`, `featureEngagement`.
- **Trạng thái xử lý:** `loading`, `ready`, `empty`, `not_configured` (`404`/`501`, không gọi lặp lại tự động), `unavailable` (`502`/`503`), `unauthorized` (`401`/`403`), `error`, `stale`. Giá trị `null` hiển thị `—`, tuyệt đối không biến thành `0`.

## 3. Yêu cầu PostHog Insights & Credential phía Server

- **Credential phía server:** Chỉ cấu hình `POSTHOG_PERSONAL_API_KEY` (`phx_*`) làm **Cloudflare Worker Secret** cho BFF; tuyệt đối không đưa vào `VITE_*` hay client bundle.
- **Đề xuất tái sử dụng PostHog Project `760712`:**
  - Cần Product Owner cung cấp hoặc xác nhận các **Insight ID** (hoặc cho phép BFF chạy HogQL / Trends / Funnel API với cache 5 phút) cho: Traffic Overview & Trends, Acquisition & Devices, Customer Funnel (`explore_open -> bag_view -> reserve_click -> reservation_confirmed`), Product Engagement Funnel (`explore_cta_click -> bag_card_click -> bag_view`), Product/Store Rankings, Retention (anonymous `distinct_id`), và Feature Engagement.
- **Hướng dẫn tích hợp cho Codex (Backend Track A03-BE):**
  1. Thêm handler `GET /api/v2/admin/analytics/overview` sau middleware Admin trong `src/server/api-v2/`.
  2. Đọc `POSTHOG_PERSONAL_API_KEY` từ Worker env secret, query PostHog Project `760712` theo `range` và `env`, trả JSON khớp `AdminAnalyticsOverviewResponse` (không trả raw events hay PII).
  3. Bật cache 5 phút và trả `meta.stale = true` nếu dùng dữ liệu dự phòng khi PostHog chậm.
- **Giới hạn đã biết:** Các chỉ số Retention chỉ ước lượng theo anonymous `distinct_id` trên trình duyệt/thiết bị sau consent; không tính tỷ lệ chuyển đổi đặt chỗ khi `BFF_RESERVATIONS_ENABLED=false`.

## 4. Triển khai A03-BE

Endpoint đi qua xác thực phiên và kiểm tra quyền hệ thống `admin.operations` trên mỗi lượt gọi, kể cả khi dữ liệu đến từ bộ nhớ đệm. Analytics dùng cùng cơ chế cấp quyền với Admin Lite và hoạt động khi cờ Admin Lite tắt. Tham số ngoài `range` và `env`, giá trị sai hoặc tham số lặp trả HTTP 400. Thiếu khóa trả HTTP 501. Khi toàn bộ truy vấn thất bại và dữ liệu dự phòng hết hạn, API trả HTTP 503. Một báo cáo có thể chứa mục lỗi cùng các mục đã tải được.

### Định nghĩa chỉ số

- Khoảng ngày là ngày lịch Việt Nam, gồm ngày hiện tại. `all` gộp hai nhãn Staging và Production đã khai báo. Đếm trình duyệt ẩn danh theo cặp môi trường và `distinct_id`, nên cùng một trình duyệt hoạt động ở hai môi trường được tính vào cả hai.
- Traffic đếm event `$pageview`, số trình duyệt phân biệt và số `$session_id` quan sát được trên các pageview. Thời lượng là khoảng giữa pageview đầu và cuối trong cửa sổ truy vấn. Một pageview trong phiên cho thời lượng quan sát bằng 0. Khi có pageview mà thiếu toàn bộ session ID, chỉ số phiên trả `null`.
- Acquisition nhóm pageview theo UTM và loại thiết bị. Tỷ trọng thiết bị dùng tổng lượng trình duyệt đếm trong từng nhóm làm mẫu số. UTM đã qua bộ lọc của hợp đồng thu thập và được kiểm tra lại khi trả báo cáo.
- Funnel đặt túi là trang chủ → Khám phá → xem túi → bấm đặt → đặt túi thành công. Funnel tương tác là bấm Khám phá → mở Khám phá → bấm thẻ túi → xem túi. Cả hai dùng chuỗi có thứ tự theo trình duyệt và môi trường, trong tối đa 7 ngày, mọi bước nằm trong khoảng chọn. Tỷ lệ của mỗi bước dùng số trình duyệt ở bước đầu của chính funnel đó. Khi hệ thống hiện tại tắt Reservation, funnel đặt túi trả `unavailable`. Event xác nhận đo hành vi client sau phản hồi thành công và có thể thấp hơn tổng giao dịch trong PostgreSQL. Pickup và đối soát chưa có event dùng cho báo cáo.
- Hiệu suất túi đếm lượt xem thực, click thẻ và click đặt riêng biệt. Hiệu suất cửa hàng dùng lượt chọn cửa hàng và click đặt. Kết quả tối đa 20 theo nhóm, chỉ nhận UUID hợp lệ. Tên được tra từ catalog công khai của môi trường runtime khi chọn Staging hoặc All. Túi/đối tác đã ẩn hoặc kết quả chỉ Production có thể chỉ hiện UUID.
- Retention tìm pageview sớm nhất trong toàn bộ lịch sử còn lưu. Trình duyệt có pageview trong khoảng chọn và lần đầu trước mốc bắt đầu được xếp vào nhóm quay lại. Đây là số liệu trình duyệt đã đồng ý đo lường.
- Feature engagement đếm riêng `roulette_spin`, `reminder_click`, `filter_applied` và `bag_section_toggle`.

### Độ tin cậy và cấu hình

Cache bộ nhớ theo Worker isolate, origin, ngày Việt Nam, khoảng, môi trường và trạng thái Reservation. TTL 300 giây, dự phòng tối đa 30 phút và giữ nguyên `generatedAt` khi đánh dấu `stale`. Cache có thể mất khi isolate khởi động lại hoặc yêu cầu vào isolate khác. Mỗi isolate giới hạn lượt làm mới đồng thời, chống truy vấn trùng khóa và tạm ngưng sau HTTP 429 theo `Retry-After`. Mỗi truy vấn có hạn 8 giây, giới hạn kích thước phản hồi, không gửi lại trong cùng lượt gọi. Response HTTP dùng `Cache-Control: no-store`.

Trong PostHog US, mở **Settings → Personal API keys**, tạo khóa giới hạn project `760712` với quyền `query:read`. Cấu hình qua **Cloudflare Dashboard → Workers & Pages → vnvh-staging → Settings → Variables and Secrets → Add → Secret** với tên `POSTHOG_PERSONAL_API_KEY`. Nhập giá trị trực tiếp trong Dashboard trong đợt triển khai được phê duyệt. Biến này chỉ được đọc từ runtime BFF. Query API dùng `https://us.posthog.com/api/projects/760712/query/` và các truy vấn HogQL cố định.

Kiểm chứng hosted trong đợt triển khai được phê duyệt bằng phiên ADMIN, CUSTOMER và khách. Đối chiếu `today` theo ICT, bộ lọc Staging và ordered funnel với PostHog. Kiểm tra thời lượng/ID phiên trên dữ liệu thu thực tế và thử hai lượt ADMIN liên tiếp để đối chiếu `generatedAt`. Unit test chỉ dùng phản hồi mô phỏng.
