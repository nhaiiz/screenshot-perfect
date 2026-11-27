# VNVH — CI/CD Foundation V1

Tài liệu vận hành cho nền tảng CI/CD trên GitHub Actions và Cloudflare Wrangler.

## 1. Phân loại Release Track (`scripts/ci/classify-changes.mjs`)

- **Frontend Fast Track (`frontend_fast`)**: Chỉ thay đổi UI khách hàng, CSS, assets, docs hoặc E2E (`src/components/` trừ `admin`/`counter`, `src/styles.css`, `src/assets/`, `public/`, `tests/e2e/`, `docs/`).
- **Standard Track (`standard`)**: Thay đổi BFF nghiệp vụ thông thường (`catalog.ts`, `reservations.ts`, `interests.ts`, `pickup.ts`, `admin-lite.ts`, `reservation-email.ts`), `src/lib/` (trừ `env.ts`), `src/routes/`, `src/hooks/`, Admin/Counter UI hoặc cấu hình build/test.
- **Protected Track (`protected`)**: Thay đổi `supabase/`, `src/lib/env.ts`, `src/test/security/`, các module auth/authorization/config/session/crypto trong `src/server/api-v2/`, `nitro.config.ts`, `wrangler*.json`, `package.json`, `bun.lock`, `.github/`, `scripts/ci/`, hoặc **bất kỳ đường dẫn không xác định/mơ hồ nào (fail closed)**.

## 2. Tương thích GitHub & Bảo vệ nhánh

- Nhánh mặc định trên GitHub (`origin`) là `main`, trạng thái repository là **private**.
- Trên gói GitHub Free cho private repository, tính năng **Environment Required Reviewers** không khả dụng. Vì vậy `deploy-staging.yml` tự thực thi đầy đủ các chốt chặn bắt buộc:
  1. Chỉ kích hoạt qua `workflow_dispatch` (yêu cầu quyền write trên repo, và file workflow phải có trên `main` mới hiển thị nút Run workflow).
  2. Bắt buộc nhập `commit_sha` 40 ký tự hex bất biến (không nhận tên nhánh), kiểm tra `git merge-base --is-ancestor` với nhánh tin cậy (`origin/main`, `origin/feat/v10-3-warm-genz-design-lab`).
  3. Kiểm tra qua GitHub Checks API rằng `VNVH CI` (`Classify Release Track`, `Typecheck, Vitest & Cloudflare Build`) đã `success` trên đúng `commit_sha` đó.
  4. Tách 2 job: `validate-and-build` (không có `CLOUDFLARE_API_TOKEN`) build `.output/` thành artifact; job `deploy` chỉ tải artifact và chạy `wrangler@4` (không chạy `npm`/`bun` hay script repo).
  5. Nếu classifier gắn nhãn `protected`, deploy bị chặn trừ khi bật `allow_protected_deploy=true`. Không bao giờ tự động chạy migration DB.

## 3. Cloudflare API Token tối thiểu (`vnvh-staging`)

Tạo **Account API Token** (hoặc scoped token) với quyền tối thiểu:
- `Account` → `Workers Scripts` → `Edit` (chỉ định resource `vnvh-staging` nếu gói Cloudflare hỗ trợ per-worker, hoặc account Staging).
- `Account` → `Account Settings` → `Read` (để `wrangler deployments list` / `versions view` hoạt động).
- `Zone` → `Workers Routes` → `Edit` giới hạn riêng cho zone `vuangonvuahoi.id.vn` (nếu custom domain route được đồng bộ khi `wrangler deploy`).
- Lưu `CLOUDFLARE_API_TOKEN` và `CLOUDFLARE_ACCOUNT_ID` vào GitHub Secrets (khuyến nghị gắn vào Environment `staging`). Tuyệt đối không đưa token vào source code hoặc log.
