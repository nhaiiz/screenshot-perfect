# VNVH — Handoff V11 & CI/CD Continuation

- **Deployed Staging Baseline (giữ nguyên):** V10.3.2 · Commit `3a2f28e7528d6227adbbbe63173d2a27042064dd` · Worker `2ccb7fb5-db22-467b-b77d-c69e27fee512` (`vnvh-staging` / `staging.vuangonvuahoi.id.vn`).
- **Rollback target sẵn sàng:** V10.3.1 · Worker `1494015b-f616-425a-b898-32ffb7dd10ef`.
- **CI/CD Foundation Branch & PR:** `ci/vnvh-foundation-v1` (PR #4, chưa merge vào `main`).

## Các bước tiếp tục chính xác

1. **Xác nhận Hosted CI trên PR #4 (`ci/vnvh-foundation-v1`):**
   - Đảm bảo cả 3 job `VNVH CI` (`Classify Release Track`, `Typecheck, Vitest & Cloudflare Build`, `Playwright Browser Regression (Isolated Fixtures)`) đều `success`.
2. **Cấu hình Repository Secrets (GitHub Free private repo):**
   - Vào **Settings → Secrets and variables → Actions → Repository secrets** (không dùng Environment Secrets trên GitHub Free private repo), thêm `CLOUDFLARE_API_TOKEN` (Account token scope riêng `vnvh-staging`) và `CLOUDFLARE_ACCOUNT_ID`.
3. **Merge PR #4 vào `main` và chạy thử deploy CI đầu tiên:**
   - Sau khi PO duyệt và merge PR #4 vào `main`, lấy **commit SHA mới trên `main`** đã có đủ 3 check `VNVH CI` pass (không dùng commit lịch sử V10.3.2 `3a2f28e7528d6227adbbbe63173d2a27042064dd` vì commit đó chưa có check-runs CI).
   - Kích hoạt **Actions → VNVH Controlled Staging Deploy → Run workflow** trên nhánh `main` với `commit_sha=<SHA mới>`, `confirm_target=vnvh-staging`, và (nếu là Protected Track) `allow_protected_deploy=true`.
4. **Quy trình Rollback không tương tác (Staging-only):**
   - Chạy **VNVH Controlled Staging Deploy** trên `main` với `commit_sha=<SHA đã pass CI trên main>`, `confirm_target=vnvh-staging`, và `rollback_version_id=2ccb7fb5-db22-467b-b77d-c69e27fee512` (hoặc `1494015b-f616-425a-b898-32ffb7dd10ef`). Workflow tự xác thực `wrangler@4.168.0 versions view` và thực thi `wrangler@4.168.0 rollback ... --yes`.
5. **Tạm dừng tính năng mới:**
   - Giữ tạm dừng **PostHog audit** và **V11 Admin design lab** cho tới khi PO kích hoạt lại sau khi chốt PR #4.
