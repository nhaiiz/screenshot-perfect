> Historical intermediate review. The subsequent complete ACL export resolves
> the truncation gap; current status/order is in README.md.

# Supplemental metadata review — still no SQL execution approved

## Completed from supplied evidence

- 15-constraints.sql attaches 4 primary keys and 1 unique constraint to the exact
  previously created indexes, then adds 4 supplied FKs. CASCADE appears only on
  bag_requests.store_id and rescue_bags.store_id. orders FKs retain default action.
  Search path qualifies the supplied unqualified REFERENCES names to public.
- 35-known-table-grants.sql reproduces all 100 received grant rows including grant
  options; it is NOT a full ACL restore and does not revoke or infer missing grants.
- 40-application-realtime.sql checks provider publication settings then adds only
  rescue_bags, orders, bag_requests with exact supplied column lists and no row
  filters. stores is not silently added despite the frontend subscription.
- Reported PostgreSQL version is 17.11; no public enums were returned. Source OIDs
  and provider-owned realtime message partitions/roles are not portable identifiers
  and are not replayed on staging.

## Remaining gap: ACL export is visibly incomplete

02-table-grants.csv.csv contains exactly 100 rows. stores/postgres only has DELETE
and INSERT whereas the earlier tables show seven owner privileges. The final
service_role group for stores is absent. This suggests result truncation, but no
missing privilege is assumed from patterns. Also absent: schema, column, sequence,
default ACLs and grantor information. A table-only information_schema export cannot
resolve these gaps or guarantee visibility of every ACL.

Use ../pending-metadata/02-complete-acls.sql, a single SELECT returning one JSON
cell, as a separately authorized read-only operator export. Download the complete
cell rather than copying a truncated preview. It includes relation base ACLs and
schema/column/default ACLs. A null section means no rows returned; preserve that
fact and do not replace it with guessed defaults. No credentials need be supplied.

IMPORTANT: received anon/authenticated grants include TRUNCATE. RLS is not applied
to TRUNCATE. This is confirmed dangerous legacy configuration, preserved only for
isolated characterization; DO NOT treat RLS-enabled as preventing table-wide data
loss. Actual request reachability still depends on API exposure/schema privileges.
Do not test this on production or silently harden the baseline while reproducing it.

## Updated final execution order (after missing ACL review and explicit approval)

00 prerequisites -> 10 tables/indexes -> 15 constraints -> 20 functions ->
30 legacy policies/function grants -> 35 received table grants + remaining exact
ACL alignment -> 40 application Realtime -> separately approved synthetic seed.

No run-all or migration is created. Files remain review candidates and individually
transactional, not a single atomic deployment. Current readiness: schema/constraints/
RPC/policies/application publication components prepared; full privilege parity is
BLOCKED on the complete ACL export. Provider extension/role compatibility must be
checked separately against staging before writes. Production behavior is unchanged.
