# VNVH — CI/CD Foundation V1

Tài liệu vận hành cho nền tảng CI/CD trên GitHub Actions và Cloudflare Wrangler (`wrangler@4.168.0`).

## 1. Phân loại Release Track (`scripts/ci/classify-changes.mjs`)

- **Frontend Fast Track (`frontend_fast`)**: Chỉ thay đổi UI khách hàng, CSS, assets, docs hoặc E2E (`src/components/` trừ `admin`/`counter`, `src/styles.css`, `src/assets/`, `public/`, `tests/e2e/`, `docs/`).
- **Standard Track (`standard`)**: Thay đổi BFF nghiệp vụ thông thường (`catalog.ts`, `reservations.ts`, `interests.ts`, `pickup.ts`, `admin-lite.ts`, `reservation-email.ts`), `src/lib/` (trừ `env.ts`), `src/routes/`, `src/hooks/`, Admin/Counter UI hoặc cấu hình build/test.
- **Protected Track (`protected`)**: Thay đổi `supabase/`, `src/lib/env.ts`, `src/test/security/`, các module auth/authorization/config/session/crypto trong `src/server/api-v2/`, `nitro.config.ts`, `wrangler*.json`, `package.json`, `bun.lock`, `.github/`, `scripts/ci/`, hoặc **bất kỳ đường dẫn không xác định/mơ hồ nào (fail closed)**.

## 2. Tương thích GitHub Free Private Repo

- Nhánh mặc định trên GitHub (`origin`) là `main`, repository ở trạng thái **private**.
- Trên gói **GitHub Free cho private repository**, cả **Environment Required Reviewers** lẫn **Deployment Environment Secrets** đều **không khả dụng** (chỉ có từ gói Pro/Team/Enterprise hoặc repo public).
- Vì vậy:
  - Sử dụng **Repository Secrets** (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) thay vì Environment Secrets.
  - Quy trình deploy an toàn dựa trên: `workflow_dispatch` chỉ chạy trên `refs/heads/main`, nhập `commit_sha` 40 ký tự hex bất biến, kiểm tra tổ tiên thuộc nhánh tin cậy, xác minh cả `.github/workflows/ci.yml` lẫn đủ 3 check (`Classify Release Track`, `Typecheck, Vitest & Cloudflare Build`, `Playwright Browser Regression (Isolated Fixtures)`) đã `success` trên đúng SHA đó, chặn `Protected Track` nếu không bật `allow_protected_deploy=true`, và tách 2 job cô lập (`validate-and-build` không có token Cloudflare; `deploy` chỉ tải artifact và xác thực `.output/server/wrangler.staging.ci.json` trước khi chạy `wrangler@4.168.0`).

## 3. Cloudflare API Token tối thiểu (ưu tiên scope riêng `vnvh-staging`)

Tạo **Account API Token** trên account chứa `vnvh-staging` với quyền tối thiểu:
- `Account` → `Workers Scripts` → `Edit` (scope giới hạn riêng cho Worker `vnvh-staging`).
- `Account` → `Account Settings` → `Read` (để `wrangler deployments list` / `versions view` hoạt động).
- **Tránh cấp quyền `Zone -> Workers Routes -> Edit`** nếu không thật sự cần thiết: custom domain `staging.vuangonvuahoi.id.vn` đã được bind sẵn trên `vnvh-staging`. Chỉ bổ sung quyền route nếu `wrangler deploy` báo lỗi đồng bộ custom domain.
- Tuyệt đối không đưa token vào source code hoặc log.

## 4. Chiến lược commit đầu tiên có CI (không dùng lại commit lịch sử V10.3.2)

- Commit lịch sử V10.3.2 (`3a2f28e7528d6227adbbbe63173d2a27042064dd`) ra đời trước khi có `.github/workflows/ci.yml`, nên **không có check-run `VNVH CI`** trên GitHub và sẽ bị cổng `deploy-staging.yml` từ chối đúng theo thiết kế.
- Chiến lược hợp lệ cho lần deploy CI đầu tiên:
  1. Merge `ci/vnvh-foundation-v1` (và `feat/v10-3-warm-genz-design-lab` nếu cần) vào `main` qua Pull Request.
  2. Lấy **commit SHA mới** trên `main` đã chạy và pass đầy đủ `.github/workflows/ci.yml` (cả Vitest + Build + Playwright E2E).
  3. Chạy `VNVH Controlled Staging Deploy` (`workflow_dispatch` trên `main`) với `commit_sha` mới đó và `confirm_target=vnvh-staging`.
