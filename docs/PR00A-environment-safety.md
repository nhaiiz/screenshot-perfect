# PR00A — Environment safety foundation

## Status and boundary

The validator and test preflight are pure, isolated helpers. They do not read
`process.env` or `import.meta.env`, create clients, resolve DNS, or send requests.
**They are NOT connected to `src/lib/cbt.ts`. The application's legacy production
fallback and deployment behavior remain unchanged. Running `npm run dev` today
can still use that fallback. Do not run integration/security flows through the
existing app until the future harness has installed actual network isolation.**
No database, RPC, RLS, payment or authentication changes are included.

## Explicit configuration convention

Future callers pass these strings to `validateEnvironment`:

- `VITE_APP_ENV`: exactly `development`, `staging` or `production`.
- `VITE_SUPABASE_URL`: canonical target origin, optionally with one root slash.
- `VITE_SUPABASE_PROJECT_REF`: hosted project identity or approved local identity.
- `VITE_SUPABASE_ANON_KEY`: public publishable key or legacy anon JWT.

`MODE`, `NODE_ENV`, dev/prod bundle flags and hostname substrings are not evidence
of deployment identity. Vite build modes select env files; `VITE_*` values become
public build configuration. Never supply a service-role/secret key there.

`.env.example` contains intentionally invalid placeholders. After target approval,
copy to an ignored `.env.local` and replace placeholders securely. Do not commit
values. This does not yet redirect the current client through the validator.
Do not use `.env` files with real configuration for ordinary unit tests.

## Trusted policy and target approval

The caller separately supplies `TargetPolicy` from reviewed operator configuration:

- Nonempty `productionProjectRefs`: known production project identities to deny
  outside production. No actual project value is embedded in these new files.
  The current known production identity must be entered into the trusted registry
  before future tests are authorized. An incomplete registry cannot identify all
  production systems. Do not let test requests control this policy.
- `approvedTargets`: exact environment + origin + projectRef registrations.
  The entire policy is validated before examining the requested target. Each
  canonical origin and each project identity has exactly one registration, even
  for unrelated targets. Duplicate production registry entries, malformed origins
  and contradictory registrations fail. Local aliases/ports need distinct
  operator-assigned identities if registered separately.

Hosted origins must be HTTPS `<20 lowercase alphanumeric characters>.supabase.co`
without nondefault port. Custom domains are intentionally unsupported for now.
Local origins must be HTTP loopback with an explicit nondefault port, exact host
and operator-assigned instance identity. Each port/host requires separate approval.
Approval asserts an operator inspected the local service; an offline validator
cannot determine whether a local proxy forwards to production.

URL credentials, paths, queries, fragments, normalization tricks, lookalike hosts,
missing registry/allowlist, project mismatches and privileged key formats fail.
`sb_publishable_*` validation checks format only: it proves neither project
ownership nor cryptographic validity. Legacy
JWT role/ref checks inspect unverified structure, not signature validity. Real
credential/project correspondence remains an operator prerequisite.

Use `validateEnvironment` for the future app adapter. Production requires explicit
production identity, URL, public key and a matching production approval; it has no
fallback. Use `preflightSecurityTarget` for integration/security workflows: it
always rejects production, including an otherwise approved production config.
Validation errors contain static guidance/codes, never supplied values. Do not log
the returned object: it contains the public client key.

## Local validation

Run `npm run typecheck` and `npm test`. The new tests use synthetic configuration
and do not connect to Supabase. Existing seven helper/routing tests remain intact.
No new dependencies or environment files with values are required.

Production build was not run for this isolated patch: the existing Lovable/Nitro
build pipeline has not been fully verified as offline and this task does not add
network isolation for build hooks. This is an unrun check, not a passing build.
Run it in a separately verified offline build environment before integration.

## Future PR00B browser/network isolation

`BrowserNetworkIsolationContract` documents requirements only. No interception,
firewall, service-worker control or WebSocket routing is implemented here.
A passing preflight proves target configuration approval, not network isolation.

A future runner must preflight before client creation/fixture setup, then install
default-deny HTTP AND WebSocket interception before opening a page. Allow exact
local app/staging origins and approved `wss` Realtime origin separately. Cover
REST/Auth/functions, redirects, SSR/Node requests, popups and workers; block service
workers or prove their interception coverage. Mock QR/payment and other external
services; do not use production bank details. Fail closed for unlisted requests
and any failed interception setup. Browser routing alone does not cover SSR/Node
outbound traffic: add corresponding runner/proxy controls and tests. Never place
keys/tokens in test logs, screenshots or request traces.

## Production integration prerequisite — separate task

Verify hosting supplies explicit variables at build time to browser and SSR.
The installed Lovable config loads `VITE_*`; sandbox server `SUPABASE_*` substitution
is not proof of production build configuration. Changing runtime env does not
rewrite an existing browser bundle. Review the trusted project registry and
approval source, complete staging tests, and secure deployment/rollback approval
before integrating this module into the lazy `db()` client. No hosting settings
or fallback were changed by this patch.

## Troubleshooting

- Missing env/key/identity: supply explicit configuration, never enable fallback.
- Placeholder URL/key rejected: replace locally with approved configuration.
- Environment mismatch: review deployment identity and registration; do not rename
  production to staging or add production to a staging approval.
- Missing allowlist/registry: obtain reviewed operator policy, not a bypass flag.
- Local target rejected: verify exact origin, port and instance; no wildcard ports.
- Unsupported custom domain: stop for a reviewed extension of identity validation.
- Production safety errors: stop the test; do not disable checks to continue.
