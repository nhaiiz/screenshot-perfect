# VNVH — CI/CD Foundation V1 (Accepted)

**Trạng thái nghiệm thu:** **TECHNICALLY ACCEPTED (ĐÃ NGHIỆM THU KỸ THUẬT)**  
**Application Baseline đang chạy trên Staging:** Commit `859c3ac1667355101216a6f1bd7ae70a1271714a` · Worker `vnvh-staging` · Version `e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` (`100%` traffic). *(Các commit tài liệu sau mốc này trên `docs/ci-cd-final-acceptance` không làm thay đổi ứng dụng đang chạy.)*

## 1. Bằng chứng nghiệm thu cuối cùng

### Xác minh trực tiếp qua Cloudflare CLI & HTTP
- **Rollout history (`wrangler@4.168.0 deployments list --name vnvh-staging`):**
  - `2026-11-27T14:31:09.441Z`: Deploy #4 → `(100%) e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` (tag `859c3ac1667355101216a6f1bd7ae70a1271714a`).
  - `2026-11-27T14:41:54.147Z`: `CI Staging rollback to 91353285-af5b-4d83-8cd1-d1445e94d95d` → `(100%) 91353285-af5b-4d83-8cd1-d1445e94d95d` (tag `2a03654bb38cae0e057802c941b66eab1c445db0`).
  - `2026-11-27T14:43:45.227Z`: `CI Staging rollback to e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` → `(100%) e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836` (tag `859c3ac1667355101216a6f1bd7ae70a1271714a`).
- **Cấu hình & 7 Secrets (`wrangler@4.168.0 versions view e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836`):** Giữ nguyên đủ 7 secrets, `BFF_SUPABASE_PROJECT_REF="hcwojuuunylyevedibsw"`, `BFF_RESERVATIONS_ENABLED="false"`, `BFF_RESERVATION_EMAIL_ENABLED="false"`, `BFF_ADMIN_LITE_ENABLED="true"`, `BFF_PICKUP_ENABLED="true"`, `BFF_CUSTOMER_AUTH_ENABLED="true"`, `BFF_AUTHORIZATION_RPC_ENABLED="true"`, Cron OFF.
- **Cloudflare Access (cả 2 domain Staging + Version Preview URL):** `https://staging.vuangonvuahoi.id.vn/`, `https://vnvh-staging.namhair14.workers.dev/`, và `https://e6c6a38a-vnvh-staging.namhair14.workers.dev/` đều trả `HTTP/1.1 302 Found` trỏ tới `https://tight-glitter-478c.cloudflareaccess.com/cdn-cgi/access/login/...`.

### Bằng chứng từ Product Owner
- Controlled Staging Deploy #4: **SUCCESS** (76 giây).
- Rollback #5 (`91353285-af5b-4d83-8cd1-d1445e94d95d`): **SUCCESS** (46 giây).
- Restore #6 (`e6c6a38a-7a85-4ced-86ed-b8f3ccf3b836`): **SUCCESS** (56 giây).
- Live Smoke Test trên Staging: **8/8 PASS**.

## 2. Phân loại Release Track & Cơ chế bảo vệ

- **Frontend Fast Track (`frontend_fast`):** UI khách hàng, CSS, assets, docs, E2E.
- **Standard Track (`standard`):** BFF nghiệp vụ thông thường, `src/lib/` (trừ `env.ts`), `src/routes/`, `src/hooks/`, Admin/Counter UI, cấu hình build/test.
- **Protected Track (`protected`):** `supabase/`, `src/lib/env.ts`, `src/test/security/`, auth/authorization/config/session/crypto trong `src/server/api-v2/`, `nitro.config.ts`, `wrangler*.json`, `package.json`, `bun.lock`, `.github/`, `scripts/ci/`, hoặc đường dẫn mơ hồ/thiếu baseline (**fail closed**).
- **Cô lập triển khai:** `ci.yml` không có Cloudflare secrets; `deploy-staging.yml` chỉ chạy `workflow_dispatch` trên `refs/heads/main`, xác minh cả 3 job trong cùng 1 run `ci.yml` cho đúng `commit_sha`, kiểm tra checksum `.tar.gz.sha256` + chặn symlink/hardlink/`..`, xác thực độc lập `wrangler.staging.ci.json`, và dùng `wrangler@4.168.0 versions upload` + `versions deploy <id>@100 --yes`.

## 3. Runbook vận hành & Rollback (Staging-only)

- **Phát triển & Release:** Nhánh tính năng từ `main` → commit & push → mở PR vào `main` → `VNVH CI` xanh → PO duyệt & merge → chạy **Actions → VNVH Controlled Staging Deploy → Run workflow** trên `main` với `commit_sha` mới trên `main` + `confirm_target=vnvh-staging` (`allow_protected_deploy=true` nếu là Protected Track).
- **Rollback không tương tác:** Chạy **VNVH Controlled Staging Deploy** trên `main` với `commit_sha` đã pass CI trên `main`, `confirm_target=vnvh-staging`, và `rollback_version_id=<UUID bản ổn định trước đó>` (workflow chạy `versions view` + `wrangler@4.168.0 rollback ... --yes`).

## 4. Giới hạn hiện tại & Quy trình gia hạn Cloudflare API Token

- **Giới hạn gói GitHub Free Private Repo:** Không hỗ trợ *Environment Required Reviewers* và *Deployment Environment Secrets*, nên workflow dùng *Repository Secrets* kết hợp cổng `workflow_dispatch` trên `main`, `confirm_target=vnvh-staging`, kiểm tra SHA/CI và `allow_protected_deploy`.
- **Gia hạn / Xoay vòng `CLOUDFLARE_API_TOKEN`:**
  1. Tạo **Account API Token** mới trên Cloudflare với quyền tối thiểu: `Account -> Workers Scripts -> Edit` (scope riêng `vnvh-staging`) + `Account -> Account Settings -> Read` (không cấp quyền Zone/Route hay Production).
  2. Cập nhật Repository Secret `CLOUDFLARE_API_TOKEN` trong **GitHub Settings → Secrets and variables → Actions**.
  3. Chạy thử kiểm tra read-only hoặc `workflow_dispatch` rollback/deploy xác nhận thành công, sau đó thu hồi (revoke) token cũ trên Cloudflare.
