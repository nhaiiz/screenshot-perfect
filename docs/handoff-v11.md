# VNVH — Handoff V11 & CI/CD Closeout

- **Trạng thái CI/CD Foundation V1:** **TECHNICALLY ACCEPTED (ĐÃ NGHIỆM THU KỸ THUẬT)**
- **Deployed Staging Application Baseline:** Commit `859c3ac1667355101216a6f1bd7ae70a1271714a` · Worker `vnvh-staging` · Active Version `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` (`100%` traffic).
- **Rollback Target đã kiểm chứng:** `91353285-af5b-4d83-8cd1-d1445e94d95d` (`2a03654bb38cae0e057802c941b66eab1c445db0`).
- **Tách biệt commit tài liệu:** Các commit trên nhánh `docs/ci-cd-final-acceptance` chỉ cập nhật tài liệu vận hành, không thay đổi mã ứng dụng đang chạy trên Staging.

## Tổng kết bằng chứng Closeout

1. **GitHub Actions (bằng chứng từ PO):** Deploy #4 (SUCCESS, 76s) → Rollback #5 về `91353285-af5b-4d83-8cd1-d1445e94d95d` (SUCCESS, 46s) → Restore #6 về `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` (SUCCESS, 56s) → Live Smoke Test **8/8 PASS**.
2. **Cloudflare CLI & Access (xác minh trực tiếp):** `wrangler@4.168.0 deployments list` xác nhận lịch sử Deploy → Rollback → Restore và `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` đang nhận `100%` traffic; `versions view` xác nhận đủ 7 secrets, DB `hcwojuuunylyevedibsw`, Reservations OFF, Email OFF, Cron OFF, Admin ON, Pickup ON; cả 2 domain Staging và Preview URL `e6c6a38a-vnvh-staging.namhair14.workers.dev` đều chuyển hướng `HTTP 302` tới `tight-glitter-478c.cloudflareaccess.com`.

## Hướng dẫn tiếp nối cho V11 & PostHog (Antigravity / Codex)

1. Luôn tách nhánh mới từ `main` mới nhất cho từng hạng mục độc lập (`feat/posthog-audit`, `feat/v11-admin-design-lab`, ...).
2. Chạy kiểm tra cục bộ (`npm run typecheck`, `npm run test`, `npm run test:e2e`) trước khi mở PR vào `main`.
3. Chờ đủ 3 job `VNVH CI` xanh và Product Owner duyệt merge vào `main`.
4. Triển khai Staging qua **Actions → VNVH Controlled Staging Deploy → Run workflow** trên `main` (chỉ Staging, giữ nguyên Access ON, Reservations OFF, Email OFF, Cron OFF, tuyệt đối không chạm Production).
5. Khi cần rollback, dùng `rollback_version_id` qua chính workflow `VNVH Controlled Staging Deploy` trên `main`.
