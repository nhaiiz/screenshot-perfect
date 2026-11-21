/**
 * ============================================================================
 * CỨU BỮA TỐI — DAILY GOOGLE SHEETS EXPORT SPECIFICATION
 * Scheduled Time: 00:15 Asia/Ho_Chi_Minh (Daily)
 * Privacy: Zero plain-text phone numbers, zero tokens, masked PII
 * ============================================================================
 */

export interface SheetDefinition {
  sheetName: string;
  description: string;
  columns: readonly string[];
  kpiFormulas?: readonly string[];
  dedupeKey: string;
}

export const CBT_GOOGLE_SHEETS_SPEC: readonly SheetDefinition[] = [
  {
    sheetName: "Daily_Summary",
    description:
      "Chỉ số tổng hợp theo ngày: GMV, số túi cứu được, tỷ lệ nhận tại quầy và doanh thu.",
    columns: [
      "date_vn",
      "total_bags_published",
      "total_bags_reserved",
      "total_pickups_completed",
      "pickup_completion_rate",
      "gross_merchandise_value_gmv",
      "merchant_payable_75pct",
      "platform_net_revenue_25pct",
      "unique_reserving_customers",
      "new_registered_customers",
      "active_sellers_count",
    ],
    kpiFormulas: [
      "pickup_completion_rate = total_pickups_completed / total_bags_reserved",
      "merchant_payable_75pct = gross_merchandise_value_gmv * 0.75",
      "platform_net_revenue_25pct = gross_merchandise_value_gmv * 0.25",
    ],
    dedupeKey: "date_vn",
  },
  {
    sheetName: "Events",
    description: "Nhật ký sự kiện đo lường từ Measurement Plan (đã loại bỏ trùng lặp và ẩn danh).",
    columns: [
      "event_id",
      "event_name",
      "timestamp_vn",
      "anonymous_visitor_id",
      "session_id",
      "device_type",
      "campaign_source",
      "properties_json",
    ],
    dedupeKey: "event_id",
  },
  {
    sheetName: "Campaigns",
    description: "Đo lường hiệu quả từng poster dán tường, mã QR trạm xe buýt và CLB sinh viên.",
    columns: [
      "campaign_code",
      "campaign_title",
      "location_channel",
      "qr_scans_count",
      "unique_visitors",
      "reservations_count",
      "completed_pickups_count",
      "scan_to_reservation_cvr",
      "is_active",
      "created_at",
    ],
    kpiFormulas: ["scan_to_reservation_cvr = reservations_count / qr_scans_count"],
    dedupeKey: "campaign_code",
  },
  {
    sheetName: "Onboarding",
    description:
      "Khảo sát đăng ký: Nguồn biết đến tự khai vs. Nguồn theo dõi thực tế và mạng lưới quen biết.",
    columns: [
      "customer_id",
      "masked_phone",
      "registered_at_vn",
      "self_reported_source",
      "tracked_utm_source",
      "source_discrepancy_flag",
      "knows_team_member",
      "team_member_name",
      "personal_referral_code",
    ],
    kpiFormulas: [
      "source_discrepancy_flag = IF(self_reported_source <> tracked_utm_source, TRUE, FALSE)",
    ],
    dedupeKey: "customer_id",
  },
  {
    sheetName: "Reservations",
    description: "Chi tiết các lượt đặt túi, mã nhận túi đã mã hóa và thời điểm xác nhận tại quầy.",
    columns: [
      "reservation_id",
      "active_date",
      "store_name",
      "bag_title",
      "masked_phone",
      "pickup_code_prefix",
      "gross_amount",
      "merchant_payable",
      "net_revenue",
      "reserved_at_vn",
      "delivered_at_vn",
      "status",
      "campaign_code",
    ],
    dedupeKey: "reservation_id",
  },
  {
    sheetName: "Seller_Performance",
    description:
      "Hiệu quả vận hành của từng quán: Tỷ lệ giao đồ, thời gian hết hàng, đánh giá sao.",
    columns: [
      "store_id",
      "store_name",
      "date_vn",
      "bags_posted",
      "bags_sold",
      "sell_through_rate",
      "pickups_completed",
      "uncollected_expired",
      "average_rating",
      "store_earnings_vnd",
    ],
    kpiFormulas: ["sell_through_rate = bags_sold / bags_posted"],
    dedupeKey: "store_id_date_vn",
  },
  {
    sheetName: "Reviews",
    description:
      "Đánh giá chất lượng thật sau khi nhận túi tại quầy (Verified Post-Pickup Reviews).",
    columns: [
      "review_id",
      "reservation_id",
      "store_name",
      "bag_title",
      "rating_stars",
      "comment_text",
      "created_at_vn",
    ],
    dedupeKey: "review_id",
  },
  {
    sheetName: "Referrals",
    description: "Chương trình giới thiệu bạn bè bằng mã cá nhân.",
    columns: [
      "referral_code",
      "owner_masked_phone",
      "invited_friends_count",
      "completed_first_orders_count",
      "referral_conversion_rate",
      "created_at_vn",
    ],
    kpiFormulas: [
      "referral_conversion_rate = completed_first_orders_count / invited_friends_count",
    ],
    dedupeKey: "referral_code",
  },
  {
    sheetName: "Retention",
    description: "Tỷ lệ khách hàng quay lại mua túi lần 2, lần 3 (Cohorts D1, D7, D14).",
    columns: [
      "cohort_date_vn",
      "cohort_size",
      "d1_active_pct",
      "d3_active_pct",
      "d7_active_pct",
      "d14_active_pct",
      "repeat_reservation_rate",
    ],
    dedupeKey: "cohort_date_vn",
  },
  {
    sheetName: "Export_Log",
    description: "Nhật ký kiểm toán (Audit Trail) của tiến trình xuất file tự động hàng đêm.",
    columns: [
      "job_id",
      "run_timestamp_vn",
      "status", // SUCCESS | RETRYING | FAILED
      "records_exported_count",
      "checksum_hash",
      "duration_ms",
      "error_message",
    ],
    dedupeKey: "job_id",
  },
];

/**
 * Generate CSV text preview for any sheet definition based on mock repository data.
 */
export function generateSheetCsvPreview(
  sheetName: string,
  rows: Record<string, unknown>[],
): string {
  const def = CBT_GOOGLE_SHEETS_SPEC.find((s) => s.sheetName === sheetName);
  if (!def) return "";

  const headers = def.columns.join(",");
  const csvRows = rows.map((row) =>
    def.columns
      .map((col) => {
        const val = row[col] ?? "";
        const str = String(val).replace(/"/g, '""');
        return `"${str}"`;
      })
      .join(","),
  );

  return "\uFEFF" + [headers, ...csvRows].join("\r\n");
}
