# VNVH — Handoff V11 & CI/CD Continuation

- **Deployed Staging Baseline (giữ nguyên):** V10.3.2 · Commit `3a2f28e7528d6227adbbbe63173d2a27042064dd` · Worker `2ccb7fb5-db22-467b-b77d-c69e27fee512` (`vnvh-staging` / `staging.vuangonvuahoi.id.vn`).
- **Rollback target sẵn sàng:** V10.3.1 · Worker `1494015b-f616-425a-b898-32ffb7dd10ef`.
- **CI/CD Foundation Branch:** `ci/vnvh-foundation-v1` (chỉ push nhánh này; chưa merge vào `main`).

## Các bước tiếp tục chính xác

1. **Xác nhận Hosted CI trên `ci/vnvh-foundation-v1`:**
   - Mở tab GitHub Actions cho nhánh `ci/vnvh-foundation-v1`, xác nhận workflow `VNVH CI` (`Classify Release Track`, `Typecheck, Vitest & Cloudflare Build`, `Playwright Browser Regression (Isolated Fixtures)`) đều `success`.
2. **Cấu hình Repository Secrets (GitHub Free private repo):**
   - Vào **Settings → Secrets and variables → Actions → Repository secrets**, thêm `CLOUDFLARE_API_TOKEN` (Account token scope riêng cho `vnvh-staging`) và `CLOUDFLARE_ACCOUNT_ID`.
3. **Kích hoạt `workflow_dispatch` qua PR vào `main`:**
   - Mở PR từ `ci/vnvh-foundation-v1` (và `feat/v10-3-warm-genz-design-lab` nếu muốn đồng bộ V10.3.2 lên `main`), đợi `VNVH CI` xanh rồi PO duyệt merge vào `main`.
   - Dùng **commit SHA mới trên `main`** đã có `VNVH CI` pass (không dùng commit lịch sử V10.3.2 `3a2f28e7528d6227adbbbe63173d2a27042064dd` vì commit đó chưa có check-runs CI) để chạy thử `VNVH Controlled Staging Deploy` với `confirm_target=vnvh-staging`.
4. **Tiếp tục phát triển tính năng sau khi chốt CI/CD:**
   - Thực hiện **PostHog audit** và **V11 Admin design lab** trên các nhánh riêng biệt theo luồng PR → `VNVH CI` → duyệt merge.
