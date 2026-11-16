# Baseline preparation — blocked pending reviewed metadata

This is not a migrations directory. No SQL or executable baseline is supplied.
The four tables and 52-column count are operator-reported inventory, not DDL.
No schema export/SQL inventory file exists in this checkout at preparation time.

Required exact definitions before producing baseline:

- Columns/types (including UUID vs other IDs), nullability, defaults, identity,
  generated expressions, enums/domains and sequences for stores, rescue_bags,
  orders and bag_requests; table owners, partitioning and dependencies.
- All PK/FK/unique/CHECK constraints including actions/deferrability/validation;
  all indexes including predicates/expressions, views and dependencies.
- ENABLE/FORCE RLS flags and complete policy definitions, permissive/restrictive
  modes, roles, USING/WITH CHECK; schema/table/column/sequence grants and default
  privileges, role membership and extension dependencies.
- Full signatures, argument defaults, return types, bodies, owner, volatility,
  security mode, search_path/configuration and EXECUTE ACLs for:
  get_orders_by_ids, reserve_rescue_bag, mark_order_pending, rate_order,
  store_get_dashboard, store_deliver_order, store_update_stock,
  store_submit_bag_request, release_expired_holds, and every helper they call.
- Custom triggers/functions including customizations on auth/storage, extension
  versions and PostgreSQL major version, publications and replica identities.
- Migration history presence/versions, external expiry scheduler, functions/jobs
  and webhook dependencies; managed-vs-application object manifest.

Obtain through a separately authorized read-only catalog export/schema-only dump.
Never import production business rows, Auth users, Storage files or secrets. Avoid
`db pull`: it can update remote history. No history repair/reset/push here.
Review definitions for embedded literals before placing anything in Git. Store
raw sensitive exports outside Git with access controls; review sanitized copies.
Redacted definitions are evidence, not an executable equivalent baseline.

Future layout after governance/metadata approval follows Supabase CLI conventions:
`supabase/config.toml`, `supabase/migrations/<version>_baseline.sql`, and optional
explicit seed configuration. Neither config nor migration is fabricated now:
PostgreSQL version/schema are unknown. Pin CLI version and inspect supported flags
before generating configuration. Creating local config must not auto-link a remote.
Baseline must preserve current behavior for characterization in isolated staging;
security fixes belong to separately reviewed PR01. Never replay full baseline on
production merely because migration history is absent.
