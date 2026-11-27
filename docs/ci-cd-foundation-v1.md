# VNVH — CI/CD Foundation V1

Tài liệu kiến trúc, vận hành và nghiệm thu nền tảng CI/CD trên GitHub Actions và Cloudflare Wrangler (`wrangler@4.168.0`).

## 1. Baseline & Trạng thái hiện tại

- **Nhánh mặc định:** `main` (`859c3ac1667355101216a6f1bd7ae70a1271714a`)
- **Staging Worker (`vnvh-staging`):** `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` (100% traffic, Deploy #4 PASS, PO Live Smoke Test 8/8 PASS)
- **Rollback Target sẵn sàng:** `91353285-af5b-4d83-8cd1-d1445e94d95d` (`2a03654bb38cae0e057802c941b66eab1c445db0`)
- **Giới hạn GitHub Free Private Repo:** Không có Environment Required Reviewers và Environment Secrets; sử dụng **Repository Secrets** (`CLOUDFLARE_API_TOKEN` scope riêng Individual Worker Editor cho `vnvh-staging`, `CLOUDFLARE_ACCOUNT_ID`).

## 2. Phân loại Release Track (`scripts/ci/classify-changes.mjs`)

- **Frontend Fast Track (`frontend_fast`):** Chỉ thay đổi UI khách hàng, CSS, assets, docs hoặc E2E.
- **Standard Track (`standard`):** Thay đổi BFF nghiệp vụ thông thường, `src/lib/` (trừ `env.ts`), `src/routes/`, `src/hooks/`, Admin/Counter UI hoặc cấu hình build/test.
- **Protected Track (`protected`):** Thay đổi `supabase/`, `src/lib/env.ts`, `src/test/security/`, auth/authorization/config/session/crypto trong `src/server/api-v2/`, `nitro.config.ts`, `wrangler*.json`, `package.json`, `bun.lock`, `.github/`, `scripts/ci/`, hoặc **đường dẫn không xác định/mơ hồ hoặc không xác lập được baseline (fail closed)**.

## 3. Kiến trúc Deploy & Bảo mật

- **CI (`ci.yml`):** Chạy 3 job (`Classify Release Track`, `Typecheck, Vitest & Cloudflare Build`, `Playwright Browser Regression (Isolated Fixtures)`) với `permissions: contents: read` và không có secret Cloudflare.
- **Cổng Deploy (`deploy-staging.yml`):**
  - Chỉ chạy qua `workflow_dispatch` trên `refs/heads/main`, bắt buộc `commit_sha` 40 ký tự hex và `confirm_target=vnvh-staging`.
  - Xác minh cả 3 job CI đều `success` trong **cùng một run** `.github/workflows/ci.yml` cho đúng `commit_sha`.
  - Đóng gói `.output/` thành `.tar.gz` + `.sha256`; job `deploy` (tách biệt khỏi build) xác thực checksum, chặn symlink/hardlink/path traversal `..` (cho phép `[...].mjs` của Nitro), và kiểm tra độc lập toàn bộ `wrangler.staging.ci.json` trước khi deploy.
  - Triển khai version-only (`wrangler@4.168.0 versions upload` + `versions view` + `versions deploy <id>@100 --yes`), không gọi `triggers deploy`, không đổi DNS/routes/Cron/Access/secrets.
  - Kiểm tra bắt buộc `HTTP 302` tới `https://tight-glitter-478c.cloudflareaccess.com/cdn-cgi/access/login/...` trên cả `staging.vuangonvuahoi.id.vn` và `vnvh-staging.namhair14.workers.dev` (cùng Version Preview URL `e6c6a38a-vnvh-staging.namhair14.workers.dev` đã xác minh đều chuyển hướng Access).

## 4. Quy trình phát triển chuẩn cho Antigravity & Codex

1. **Feature Branch:** Tạo nhánh mới từ `main` mới nhất (ví dụ `feat/...` hoặc `fix/...`).
2. **Commit & Push:** Commit tối giản theo scope và push nhánh tính năng lên `origin`.
3. **Pull Request & CI:** Mở PR vào `main`; đợi toàn bộ 3 job của `VNVH CI` xanh.
4. **PO Approval & Merge:** Chỉ merge vào `main` sau khi Product Owner duyệt PR.
5. **Controlled Staging Deployment:** Lấy **commit SHA mới trên `main`** đã pass `VNVH CI`, chạy **Actions → VNVH Controlled Staging Deploy → Run workflow** trên `main` (`confirm_target=vnvh-staging`, bật `allow_protected_deploy=true` nếu là Protected Track).
6. **Non-Interactive Rollback (Staging-only):** Chạy **VNVH Controlled Staging Deploy** trên `main` với `commit_sha` đã pass CI, `confirm_target=vnvh-staging` và `rollback_version_id=<UUID bản ổn định trước đó>` (workflow thực thi `wrangler@4.168.0 rollback ... --yes`).
