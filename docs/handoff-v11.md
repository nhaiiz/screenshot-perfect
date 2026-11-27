# VNVH — Handoff V11 & CI/CD Final Acceptance

## 1. Baseline & Trạng thái nghiệm thu CI/CD Foundation V1

- **Main Commit:** `859c3ac1667355101216a6f1bd7ae70a1271714a`
- **Active Staging Worker:** `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` (`100%` traffic, Deploy #4 SUCCESS, PO Live Smoke Test `8/8 PASS`)
- **Rollback Target:** `91353285-af5b-4d83-8cd1-d1445e94d95d` (`2a03654bb38cae0e057802c941b66eab1c445db0`)
- **Preview & Staging Access Protection:** Đã xác minh cả `staging.vuangonvuahoi.id.vn`, `vnvh-staging.namhair14.workers.dev`, và Version Preview URL `e6c6a38a-vnvh-staging.namhair14.workers.dev` đều trả `HTTP 302` tới `https://tight-glitter-478c.cloudflareaccess.com/cdn-cgi/access/login/...`.
- **Trạng thái Rollback Test qua GitHub Actions:** `NOT VERIFIED` từ CLI (môi trường không có `gh` CLI nên không thể kích hoạt `workflow_dispatch`). **CI/CD Foundation V1 chưa được tuyên bố nghiệm thu hoàn toàn cho tới khi PO chạy xong 2 bước rollback & khôi phục bên dưới.**

## 2. Input thủ công cho Product Owner hoàn tất Task 2 (GitHub Actions)

1. **Bước 1 — Rollback về `91353285-af5b-4d83-8cd1-d1445e94d95d`:**
   - Mở **GitHub → Actions → VNVH Controlled Staging Deploy → Run workflow** (Branch: `main`)
   - `commit_sha`: `859c3ac1667355101216a6f1bd7ae70a1271714a`
   - `confirm_target`: `vnvh-staging`
   - `rollback_version_id`: `91353285-af5b-4d83-8cd1-d1445e94d95d`
   - Sau khi chạy xong, xác nhận `91353285-af5b-4d83-8cd1-d1445e94d95d` nhận `100%` traffic, 7 secrets và Access còn nguyên vẹn.
2. **Bước 2 — Khôi phục lại `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836`:**
   - Chạy lại **VNVH Controlled Staging Deploy** (Branch: `main`)
   - `commit_sha`: `859c3ac1667355101216a6f1bd7ae70a1271714a`
   - `confirm_target`: `vnvh-staging`
   - `rollback_version_id`: `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836`
   - Xác nhận `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` trở lại `100%` traffic và cả 2 domain Staging + Preview URL giữ nguyên Cloudflare Access.

## 3. Hướng dẫn tiếp tục cho Antigravity & Codex (V11 & PostHog)

- Sau khi PO hoàn tất kiểm tra Rollback & duyệt merge `docs/ci-cd-final-acceptance`:
  - Luôn phát triển trên nhánh riêng (`feat/posthog-audit`, `feat/v11-admin-design-lab`, v.v.) tách từ `main`.
  - Chạy `npm run typecheck`, `npm run test`, `npm run test:e2e` cục bộ trước khi mở PR vào `main`.
  - Mọi deploy lên `vnvh-staging` chỉ thực hiện qua `VNVH Controlled Staging Deploy` trên `main` sau khi `VNVH CI` xanh và có phê duyệt của PO; giữ nguyên `BFF_RESERVATIONS_ENABLED="false"`, `BFF_RESERVATION_EMAIL_ENABLED="false"`, Cron OFF, Cloudflare Access ON và tuyệt đối không đụng Production.
