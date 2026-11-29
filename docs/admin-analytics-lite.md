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
- Funnel đặt túi là trang chủ → Khám phá → xem túi → bấm đặt → đặt túi thành công. Funnel tương tác là bấm Khám phá → mở Khám phá → bấm thẻ túi → xem túi. Cả hai dùng chuỗi có thứ tự theo trình duyệt và môi trường, trong tối đa 7 ngày, mọi bước nằm trong khoảng chọn. Tỷ lệ của mỗi bước dùng số trình duyệt ở bước đầu của chính funnel đó. Khi Reservation tắt, các bước tương tác vẫn khả dụng và bước xác nhận trả `null`. Event xác nhận đo hành vi client sau phản hồi thành công và có thể thấp hơn tổng giao dịch trong PostgreSQL. Pickup và đối soát chưa có event dùng cho báo cáo.
- Hiệu suất túi đếm lượt xem thực, click thẻ và click đặt riêng biệt. Hiệu suất cửa hàng dùng lượt chọn cửa hàng và click đặt. Kết quả tối đa 20 theo nhóm, chỉ nhận UUID hợp lệ. Tên được tra từ catalog công khai của môi trường runtime khi chọn Staging hoặc All. Túi/đối tác đã ẩn hoặc kết quả chỉ Production có thể chỉ hiện UUID.
- Retention tìm pageview sớm nhất trong toàn bộ lịch sử còn lưu. Trình duyệt có pageview trong khoảng chọn và lần đầu trước mốc bắt đầu được xếp vào nhóm quay lại. Đây là số liệu trình duyệt đã đồng ý đo lường.
- Feature engagement đếm riêng `roulette_spin`, `reminder_click`, `filter_applied` và `bag_section_toggle`.

### Độ tin cậy và cấu hình

Cache bộ nhớ theo Worker isolate, origin, ngày Việt Nam, khoảng, môi trường và trạng thái Reservation. TTL 300 giây, dự phòng tối đa 30 phút và giữ nguyên `generatedAt` khi đánh dấu `stale`. Cache có thể mất khi isolate khởi động lại hoặc yêu cầu vào isolate khác. Mỗi isolate giới hạn lượt làm mới đồng thời, chống truy vấn trùng khóa và tạm ngưng sau HTTP 429 theo `Retry-After`. Mỗi truy vấn có hạn 8 giây, giới hạn kích thước phản hồi, không gửi lại trong cùng lượt gọi. Response HTTP dùng `Cache-Control: no-store`.

Trong PostHog US, mở **Settings → Personal API keys**, tạo khóa giới hạn project `760712` với quyền `query:read`. Cấu hình qua **Cloudflare Dashboard → Workers & Pages → vnvh-staging → Settings → Variables and Secrets → Add → Secret** với tên `POSTHOG_PERSONAL_API_KEY`. Nhập giá trị trực tiếp trong Dashboard trong đợt triển khai được phê duyệt. Biến này chỉ được đọc từ runtime BFF. Query API dùng `https://us.posthog.com/api/projects/760712/query/` và các truy vấn HogQL cố định.

Kiểm chứng hosted trong đợt triển khai được phê duyệt bằng phiên ADMIN, CUSTOMER và khách. Đối chiếu `today` theo ICT, bộ lọc Staging và ordered funnel với PostHog. Kiểm tra thời lượng/ID phiên trên dữ liệu thu thực tế và thử hai lượt ADMIN liên tiếp để đối chiếu `generatedAt`. Unit test chỉ dùng phản hồi mô phỏng.

## 5. A03.1 — Đối chiếu dữ liệu Staging

- **Traffic Trends.** BFF lấy chỉ số ngày bằng `intDiv(toUnixTimestamp(timestamp) - firstEpochSecond, 86400)` trên cửa sổ nửa mở tính từ 00:00 ICT. BFF chuyển chỉ số thành `YYYY-MM-DD`, kiểm tra trùng ngày, giới hạn cửa sổ và chấp nhận số nguyên an toàn dạng JSON number hoặc chuỗi thập phân. Chỉ điền 0 cho ngày vắng mặt khi truy vấn thành công. Truy vấn lỗi trả `status: "error"` với `points: []`. Chưa có phản hồi gốc của Staging để phân biệt lỗi cũ nằm ở HogQL hay dạng dữ liệu trả về.
- **Ordered funnels.** Truy vấn cũ truyền `Int64` từ `toUnixTimestamp64Milli` vào `windowFunnel`, trong khi ClickHouse yêu cầu kiểu thời gian được hỗ trợ hoặc số nguyên không dấu. Truy vấn mới ép sang `UInt64` qua `_toUInt64`, giữ `strict_increase`, tối đa 7 ngày và cohort theo môi trường + trình duyệt. Điều kiện trang chủ đưa giá trị thiếu về false. Đây là lỗi kiểu xác minh được theo đặc tả. Chưa có mã lỗi gốc từ lần gọi Staging. [Kiểu timestamp ClickHouse](https://clickhouse.com/docs/reference/functions/regular-functions/type-conversion-functions#toUnixTimestamp64Milli) · [windowFunnel](https://clickhouse.com/docs/sql-reference/aggregate-functions/parametric-functions#windowfunnel) · [HogQL](https://posthog.com/docs/sql/clickhouse-functions)
- **Bàn giao Antigravity.** `FunnelStepMetric.count` nhận thêm `null`. Khi Reservation tắt, API vẫn đo bốn bước hành vi từ event thực tế, kể cả `reserve_click` lịch sử, rồi trả bước `reservation_confirmed` với `count: null` và `conversionPct: null`. UI hiển thị “—” và “Chưa mở đặt giữ”. Trong cohort không có sự kiện, 0 đo được vẫn hiển thị 0. Tỷ lệ ở mỗi bước dựa trên số trình duyệt ở bước đầu của cùng funnel.
- **Định nghĩa đối chiếu.** Pageviews là event `$pageview`; unique visitors dùng cặp môi trường và `distinct_id` của trình duyệt sau consent. Phiên dùng cặp môi trường và `$session_id` quan sát trên pageview. Thời lượng lấy chênh lệch pageview đầu và cuối **trong khoảng lọc**; native PostHog dùng hoạt động trong phiên với `$session_duration`, nên có thể chênh ngay khi số phiên bằng nhau. Returning có pageview trong khoảng và lần pageview sớm nhất trong toàn bộ lịch sử còn lưu trước khoảng. Một trình duyệt có thể thuộc nhiều nhóm thiết bị hoặc UTM. Các tỷ trọng thiết bị dùng tổng số thuộc nhóm, UTM từ thuộc tính event tập trung vào lượt xem thay vì session-entry UTM. `all` gồm Staging và Production có nhãn rõ ràng; các event thiếu hoặc sai nhãn bị loại. Chưa đối chiếu cấu hình cụ thể của từng insight hosted. [PostHog Sessions](https://posthog.com/docs/data/sessions)
- **Traffic kiểm thử.** Seed PR01 có các cửa hàng `FICTIONAL TEST STORE` với UUID cố định. Tracking hiện chặn localhost, development và WebDriver; các đợt test thủ công qua trình duyệt thật sau consent vẫn có thể phát sinh event Staging. Nhãn hoặc UUID của túi chỉ nhận diện đối tượng được xem, chưa xác định người xem hay mục đích. Catalog công khai hiện chỉ phân giải tên các đối tượng còn đủ điều kiện; giữ nhãn theo UUID khi thiếu bản ghi. Đề xuất duyệt thuộc tính dành riêng cho phiên kiểm thử, ví dụ `traffic_class=synthetic`, do quy trình smoke test đánh dấu chủ động và lọc bằng điều kiện cố định ở mọi query. Giữ traffic Staging chưa đánh dấu. Nếu cần ẩn các thực thể kiểm thử trong bảng xếp hạng lịch sử, dùng danh sách UUID fixture đã đối chiếu; pageview lịch sử không có dấu phân loại thì giữ nguyên. Chưa đổi tracking hoặc cài đặt hosted.

### Chẩn đoán chỉ đọc cho Product Owner

Trong PostHog US project `760712`, mở SQL editor và chạy từng truy vấn dưới đây. Ví dụ dùng cùng cửa sổ 30 ngày ICT kết thúc sau ngày 29/11/2026. Giữ cùng khoảng và môi trường ở cả hai phiên bản. Ghi lại tên truy vấn, trạng thái, mã lỗi nếu có, số dòng và kiểu cột. Khi xem Worker logs của bản hotfix, lọc `[Admin analytics] Query failed` và ghi lại `name`, `category`, `status` nếu có. Chỉ chia sẻ các trường đã nêu.

```sql
-- Traffic Trends gốc. Chạy riêng để phân biệt lỗi SQL và lỗi shape.
SELECT toString(toDate(timestamp, 'Asia/Ho_Chi_Minh')) AS day,
       count(), uniqExactIf(tuple(properties.environment, distinct_id), distinct_id != '')
FROM events
WHERE properties.environment = 'staging' AND event = '$pageview'
  AND timestamp >= toDateTime('2026-10-30 17:00:00', 'UTC')
  AND timestamp < toDateTime('2026-11-29 17:00:00', 'UTC')
GROUP BY day ORDER BY day

-- Để kiểm tra bản sửa, thay biểu thức day bằng biểu thức sau
-- và đổi GROUP BY / ORDER BY thành day_index.
-- intDiv(toUnixTimestamp(timestamp) - 1793379600, 86400) AS day_index
```

```sql
-- Engagement funnel bản sửa. Để kiểm tra bản cũ, chạy riêng với
-- toUnixTimestamp64Milli(toDateTime64(timestamp, 3)) thay cho _toUInt64(...).
SELECT countIf(progress >= 1), countIf(progress >= 2),
       countIf(progress >= 3), countIf(progress >= 4)
FROM (
  SELECT windowFunnel(604800000, 'strict_increase')(
    _toUInt64(toUnixTimestamp64Milli(timestamp)),
    event = 'explore_cta_click', event = 'explore_open',
    event = 'bag_card_click', event = 'bag_view'
  ) AS progress
  FROM events
  WHERE properties.environment = 'staging' AND distinct_id != ''
    AND event IN ('explore_cta_click', 'explore_open', 'bag_card_click', 'bag_view')
    AND timestamp >= toDateTime('2026-10-30 17:00:00', 'UTC')
    AND timestamp < toDateTime('2026-11-29 17:00:00', 'UTC')
  GROUP BY properties.environment, distinct_id
)
```
