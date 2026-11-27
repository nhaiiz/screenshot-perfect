# Synthetic seed procedure (not executable yet)

`scenarios.json` is a deterministic test specification, NOT INSERT-ready rows.
No SQL loader is supplied because actual types/required columns and role model
are unknown. No automatic seed runs on reset/start/deploy are configured.

After schema review and separate write approval:

1. Map scenario labels to reviewed types and stable fixture IDs in an explicit
   versioned adapter. Choose a fixed Vietnam-time clock relative to which opening,
   hold-expiry and active-date fixtures are generated. E2E must freeze browser time
   or deliberately regenerate the clock; DB time needs separate controlled fixtures.
2. Create only test Auth identities in staging via a separately approved bootstrap;
   fixture role labels do not establish real owner/staff/admin authorization. Do not
   fabricate role tables until the corresponding design/schema is approved.
3. Generate synthetic contact fields and test-only credentials at execution time;
   never copy a production phone, PIN, token, account or user. Disable external
   notifications and mock payment/QR. Do not emit credentials to logs or artifacts.
4. Preflight the explicit target immediately before bootstrap/load. Independently
   verify the DATABASE connection's project identity too: a passing API URL check
   cannot authorize a different DB URL. No DATABASE_URL is accepted by this tool.
5. Operator reviews target, baseline hash, adapter version, clock, fixture IDs,
   mutation scope and cleanup plan; obtain explicit staging-write approval.
6. Future loader uses a transaction for database fixtures, FK order, stable IDs
   and fixture-scoped upsert semantics. Handle Auth provisioning separately with
   compensating cleanup; it is not part of the SQL transaction. Do not disable
   RLS/constraints or delete non-fixture rows to get a passing seed.
7. Verify expected row counts/relations/invariants and record only sanitized
   manifest/checksums. Re-running the same seed must not duplicate fixtures.
8. Cleanup only IDs in the run's fixture manifest after approval. Do not truncate
   or reset a remote database. Prove fixture isolation and repeatability on local/
   staging before integration tests; never use privileged clients as test actors.

Until the adapter and baseline exist, loading is BLOCKED, not a passing seed check.
