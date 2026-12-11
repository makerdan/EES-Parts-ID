# Workspace

## Overview

pnpm workspace monorepo using TypeScript. **Parts ID** — Expo (React Native) electrical parts identification and warehouse inventory lookup tool.

Parts ID targets stable **Expo SDK 58** (Expo 58.0.23, React Native 0.88.1,
React 19.3, Clerk Expo 4.15). SDK 58 requires **iOS 16.4 or newer**.
Use an Expo Go client that explicitly supports SDK 58; a successful bundle is
not evidence of on-device startup. This upgrade does not update Expo Go, Apple's
iOS SDK, or enable native-build-only capabilities such as remote push delivery.
See [SDK 58 delivery evidence and device instructions](docs/validation/parts-id-sdk58-delivery.md).

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9 workspace; 6.0 for Parts ID (Expo SDK 58)
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM (pg_trgm, unaccent extensions enabled)
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Mobile**: Expo Router v6 + React Native Web (web preview)
- **AI**: OpenAI gpt-5.1 (photo ID), gpt-5-mini (enrichment) via Replit AI Integrations proxy

## Artifacts

### parts-id (Expo mobile app)
- Clerk authentication; the client receives only the Clerk publishable key and public API/origin configuration
- **Google OAuth redirect URL**: set `EXPO_PUBLIC_APP_URL` to the canonical production origin (e.g. `https://your-app.replit.app`). The web OAuth callback is built from this value so the redirect URL is predictable. In Clerk Dashboard → Paths → "Allowed redirect URLs" add `https://your-app.replit.app/sso-callback`. Without this entry Google rejects the redirect and the user sees a blank page. Omit the env var in local dev — it falls back to `window.location.origin`.
- 3 tabs: Search, Photo ID, Upload/Inventory
- Dark industrial amber theme (primary: #f59e0b, dark bg: #0d1117)
- Fuse.js offline fuzzy search fallback
- AI photo identification via OpenAI vision
- Per-item manual keyword editing UI
- Floating Reference modal with electrical abbreviations/slang

### api-server (Express API)
Routes:
- `POST /api/inventory/search` — semantic search with Fuse.js fallback
- `GET /api/inventory` — list all inventory
- `POST /api/inventory/batch` — upsert batch (no wipe)
- `POST /api/inventory/enrich` — AI batch keyword enrichment (SSE)
- `PATCH /api/inventory/:id/enrich` — force re-enrich a single part with fresh AI keywords (admin)
- `PATCH /api/inventory/:id/keywords` — per-item keyword edit
- `POST /api/ai/identify` — OpenAI photo identification
- `GET /api/ai/reference` — SSE reference stream
- `GET /api/dictionaries/*` — abbreviations, vendors, synonyms, misspellings, slang

### DB Schema
Tables: `inventory`, `abbreviation_map`, `vendor_map`, `synonym_map`, `misspelling_map`, `electrical_slang_map`

### Seed Data
210 abbreviations, 66 vendors, 177 synonyms, 283 misspellings, 144 slang entries
Seed: `DATABASE_ENV=development node --import tsx/esm --no-warnings src/seed/run.ts` from `artifacts/api-server/`

`DATABASE_URL` is provided by Replit PostgreSQL and is server-only. The API
requires `DATABASE_ENV=production` in deployment; tests require `test`; seed
and schema commands reject `production`. Never place database URLs, Clerk
secret material, AI keys, or object-storage settings in the mobile/web bundle.

Direct API Jest runs use the caller's `DATABASE_URL`; `DATABASE_ENV=test` is a
safety label and does not select a different connection URL. Any test hosts
configured with the same URL share the same database and login fixtures.
The Heavy tier is an exception: it provisions a private temporary PostgreSQL
instance before its workload and replaces inherited database settings for all
of its steps. Other tiers and direct database checks use their configured connection.
The GitHub Actions workflow starts its own PostgreSQL service for each job.
The Jest wrapper holds a PostgreSQL advisory
session lock for each invocation so stale-login recovery can distinguish a
live invocation on another host from one whose database session has ended.

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Expo SDK version drift

Parts ID targets Expo SDK 58. The registered fast-tier `parts-id-dependency-contract` step checks the declared and installed Parts ID packages against Expo SDK 58's bundled native-module matrix; it does not run Expo Doctor. There is no root Doctor script and no registered Expo Doctor validation step. After bumping an Expo-related dependency, run that contract (`node scripts/test/parts-id-dependency-contract.test.mjs`) and, when a separate manual Doctor observation is wanted, run `CI=1 pnpm --filter @workspace/parts-id exec expo install --check` and `CI=1 pnpm dlx expo-doctor@latest` from `artifacts/parts-id` (network-dependent; record the result as manual evidence, as in the SDK 58 delivery record). Drift causes Metro resolution errors at runtime.

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## Validation tier conventions

Every task plan must declare exactly one validation tier. This prevents all four tiers from firing simultaneously during task validation and makes the validation screen readable.

### Tier names and coverage

| Tier | Runner command | What it covers | Typical duration |
|---|---|---|---|
| `fast` | `test-fast` | Static checks: scoped Failure/Regression Guards, `tsc`, lint, config, port, and bundle-domain checks | ~5 min |
| `standard` | `test-standard` | fast + codegen/spec/env checks, Failure Gate contract coverage, and tests | ~20 min |
| `standard-plus` | `test-standard-plus` | standard + `schema-check`, `verify-fts`, `api-server-coverage`, `security-audit`, `post-merge-health-test` | ~30 min (45 min post-lock budget) |
| `heavy` | `test-heavy` | standard-plus + `protected-map-concurrency` | ~30 min (45 min post-lock budget) |

**Picking a tier (defaults unless the plan clearly implies otherwise):**
- `fast` — static checks suffice for report-only audits, documentation, pure config, or non-behavioral refactors with no test-bearing change
- `standard` — most behavior fixes, features, and test changes; includes codegen/spec/env checks, the Failure Gate contract, and tests
- `standard-plus` — DB schema, auth/security, or API contract/route changes needing schema, coverage, security, and post-merge checks
- `heavy` — standard-plus plus `protected-map-concurrency`; use when that smoke step is relevant or the plan explicitly requires full-tier verification, not merely because it changes schema, auth, API routes, or multiple packages

Use the lightest sufficient registered command. Migration/Drizzle/SQL schema work must not fall below standard-plus; investigate soft under-tier warnings before choosing less. This is plan-level selection, not evidence that completion validation ran additional tiers.

### Plan file format

Every task plan markdown file must include a `## Validation tier` section with exactly one of the four tier names on the next non-blank line:

```markdown
## Validation tier
standard
```

Before creating a task, run both plan guards with the task file scoped:

```bash
TASK_PLAN_FILE=.local/tasks/my-plan.md node scripts/check-failure-gate.mjs
TASK_PLAN_FILE=.local/tasks/my-plan.md node scripts/check-regression-guard.mjs
bash scripts/check-plan-tier.sh .local/tasks/my-plan.md
```

The script exits 0 if the tier is valid, 1 with a clear error otherwise.
Plans with a detailed `## Validation` section are parsed by the same canonical
parser used before sealed dispatch (LF or CRLF), so duplicate or conflicting
declarations fail. Plans with neither that section nor a `**Command:**` line are
accepted as the historical tier-only form. Below standard-plus, migration,
Drizzle or SQL terms hard-fail only in active scope; mentions only under
`Out of scope`/excluded sections, in quoted or fenced text, or on negated lines
produce a non-blocking warning to confirm no schema change is included.

### Agent completion convention

Task copies never sync with main through Git or SSH (git pull, fetch, merge, or the subrepl-* remotes). Those remotes are platform-only and reject agent connections. Use the platform's update-from-main operation if available; otherwise finish the task and let it be applied from its card.

When a task agent finishes work:

1. Resolve the task plan through the completion-selection boundary. Missing, unreadable, duplicate, conflicting, or invalid declarations stop completion before validation starts.
   Keep all four tier scripts/workflows available, but mark only the intended
   completion tier with `metadata.isValidation = true`. This workspace currently
   selects `test-standard`; the other three workflows have that flag false.
   Verify the live validation-command list contains only the plan-selected tier.
   A different task tier requires a schema-validated configuration selection,
   not broader dispatch, deleted workloads, or weaker tier guards. The Project
   run button continues to run only `test-fast`. A task plan is bound to exactly
   one tier: every other tier rejects that task, and a duplicate start of the
   bound tier also rejects. Wrong-tier starts exit non-zero and appear as failed
   with a “not bound to this task” message. Duplicate starts also exit
   non-zero; no rejected start is a validation pass.
2. Call `startValidationRun` once with the returned one-element `commandIds` array. This applies equally to `test-fast`, `test-standard`, `test-standard-plus`, and `test-heavy`.
3. Wait for that run to become terminal. Only a run whose overall status and single selected command are both `PASSED` is completion evidence.
4. Cite the successful run ID when calling `markTaskComplete`. Do not request or allow a second broad completion validation.
   Finish all source, report, memory and package writers before starting that
   run. Input-integrity failures now report the actual active step and retain
   changed source identities (never contents) in the attempt's `input-drift.json`.

Only `test-fast` keeps an implicit no-plan fallback, for the Project workflow.
For intentional ad-hoc checks, use `pnpm run test-standard:adhoc`,
`pnpm run test-standard-plus:adhoc`, or `pnpm run test-heavy:adhoc` for the
heavier tiers. Remote CI also uses its explicit ad-hoc command
(`pnpm run test-standard-plus:adhoc`). These runs are not task-plan-locked
completion evidence. While a completion handoff exists, no tier may fall back
to ad-hoc mode.

### `gate-guard` check

`gate-guard` (`scripts/check-gate-integrity.sh`) runs second in every tier, immediately after `node-runtime`. It fails immediately if the Project CI gate contains anything other than `test-fast`. If it fails:

1. Check `.replit` — the `[[workflows.workflow]]` block named `"Project"` must have exactly one `[[workflows.workflow.tasks]]` entry: `task = "workflow.run"` / `args = "test-fast"`.
2. Remove any extra entries and re-run.

## Agent rules

### Proportionality guidance — Unified Light

Selected project guidance: [ARCHITECTURE (Unified Light)](docs/architecture-unified-light.md),
revision **2026-10-26 — task-plan comparison and simplification of existing systems**.
The project copy preserves the supplied text, including its pre-selection status;
this section records the owner's adoption of compatible guidance. Unified Master
is explanatory context, not another gate.

Relevant canonical custom contracts under `.agents` and approved task obligations
remain governing. Light's descriptions of newer contracts do not replace locally
selected contracts, waive protections, or establish FGU adoption or runtime activation.

- During existing execution preflight, briefly compare the selected plan with
  current implementation, governing contracts, and Light: still needed, accurate,
  proportionate, and authorized. Proceed unchanged when compatible. Reconcile
  stale text through supported updates, preserving required identities, seals,
  and bindings. Explain consequential conflicts and the smallest amendment before
  changing them; obtain approval for material changes not already authorized.
  No backlog-wide review is a prerequisite, and adoption does not interrupt or
  automatically resume older work.
- Reuse existing application mechanisms, owning suites, runners, and unaffected
  applicable evidence. Add complexity only for an identified current need.
  Preserve required checks and acceptance; this is judgment within existing
  preflight, not a new framework, synchronization service, reviewer task, scanner,
  activation gate, or enforcement task batch.
- For concrete existing complexity, recommend **retain, simplify, retire, or defer**
  with a specific reason. Preserve necessary protections and historical evidence,
  not automatically every old mechanism. Operational cleanup requires scoped
  authorization; historical records are not rewrite targets.

This adoption changes guidance only: no canonical skills, application code,
validation workloads, runtime activation, task states, or historical records are
changed by implication. It authorizes neither deployment nor automatic resumption.
Report actual checks and unresolved decisions concisely, then stop at the requested
outcome.

### Canonical skill sources — projection retired

The owner-selected November 26 skill bundle is a **definition-only replacement**.
Its exact payloads are inventoried in
`scripts/test/fixtures/canonical-skill-bundle-manifest.json`; see
`docs/validation/attached-skill-updates.md` for delivery and compatibility limits.
Follow-up Discovery was added; Follow-up Tasks remains selected and unchanged.
The supplied router's verification-task workflow and prohibition on platform-only
`.local/skills` sources are not adopted. Existing canonical source selection,
platform skill access, ordinary task authorization and optional independent-review
policy remain governing. The supplied mirror-sync definition does not supersede
the projection retirement below or authorize restoring that pipeline. Do not
rewrite supplied skill bytes to hide these compatibility limits.
The added Failure Gate resumable-validation reference is included in full-contract
revision identity only; its per-file reuse scheme is not activated by installation.
Existing explicitly selected checkpoint/retry behavior and tier workloads stay unchanged.

The owner explicitly authorized source-projection retirement and its canonical
contract and validation amendments. Select custom skills directly from
`.agents/skills/<skill-id>/` and their required references; never substitute
runtime mirrors or generated copies. Default platform skills supplied only
under `.local/skills` remain usable. No account projection, source environment
variable, or mirror check is a prerequisite for ordinary custom-skill use.

Projection sync/loading/recovery and their obsolete tests are retired. The
optional read-only `account-skill:status` command and its status/privacy checks
remain; see [the current contract](docs/validation/account-level-skills.md).
Retain private-output exclusions and historical evidence. Do not recreate the
pipeline from old plans, delete uncertain legacy state, modify platform mirrors,
or automatically resume older tasks.

### Failure Gate (always active)

The owner-selected `observed-long-runs` package is canonical at
`.agents/skills/failure-gate-unified/` (normative package fingerprint
`fbabc043ffa91c5c03a5d6b8fbf7f8c533d1f1ec6293f0eba53c5540ebd1fc59`);
the canonical-path runtime pin is
`359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14` in
`admission-contracts.json`. Both fingerprints cover every normative manifest
file. Earlier package and runtime revisions remain exact historical sources,
not rewritten records. The immediately previous full-contract runtime
`a58fb2fa…` is snapshotted under `.agents/history/failure-gate/a58fb2fa…/`;
its four-file mapping preserves in-flight seals. Older full-contract runtime
`aa61cf97…` and the original `5ea3dd70…` package plus `cc38ffd5…`,
`16cc3dcb…`, `018a2808…`, and `3dad7eea…` runtime revisions remain historical.
In-flight tasks retain their sealed revision. Optional resumable validation was
previously adopted by owner-directed maintenance; see
`docs/validation/resumable-validation-adoption.md`. No runner, tier, normal test
selection or budget changed in this definition update. Long bound-tier runs use
the Agent's supported background tools with keep-awake and one
check-in; terminal outcomes are reported without requiring a user status request.
This follows the skill's observed-run procedure without adding a watcher or
notification service.
See `docs/validation/failure-gate-package-reconciliation.md` for the exact
selected archive and prospective definition-maintenance boundary.
See [the migration handoff](docs/validation/failure-gate-migration.md)
for the prospective rename, separate environment acceptance and rollback.

Authorized main work may resume through normal scope/approval and admission
preflight. The existing workload-drift rejection is not waived. Affected older
isolated workers must remain paused/no-Apply until their own supported transition;
their authority is unchanged, and isolated migration/acceptance remain pending,
not accepted or disabled. Do not automatically resume tasks or merge old gate files.

Current draft execution admission uses
[`docs/validation/task-admission.md`](docs/validation/task-admission.md).
New scaffolds are unadmitted drafts. Provision them through
`scripts/task-admission.mjs`, not by treating a Markdown filename as an ID.
Existing legacy plans and their old structural checks are preserved, not
retroactively admitted. Current-contract plans require their immutable local
reservation, sealed revision, pinned contracts and matching execution context.

Every Planner and Build agent must follow the canonical Failure Gate package at
`.agents/skills/failure-gate-unified/`, including every applicable normative reference.
Companion skills use this same canonical path. Do not create a second active
skill directory or a discovery shim at the former `failure-gate/` path.
Historical definitions under `.agents/history/` and staged source copies are
not instructions for new work. Unified Light does not waive these contracts.

Superseded v4 installation proposals and their retained approval/coordinator
designs are non-executable history, not outstanding Unified requirements or
authority to recreate that machinery. Do not add custom native-host approval
adapters, decision-source services or equivalent authorization dependencies,
including dormant compatibility paths. Administrative retirement is not a
validation PASS and does not close unfinished workload-drift or isolated-worker
transition obligations.

#### Scaffolding helper

When creating a plan, use `node scripts/new-plan.mjs <slug> --why "<real reason>" --tier <tier>`. `scripts/new-task-plan.mjs` remains a compatible alias. The scaffold writes the required baseline, validation, legacy tier, and Regression Guard sections, then runs a task-scoped repair pass.

#### Draft preparation and execution admission

1. Inspect the requested scope, canonical contracts, actual tier workloads,
   relevant memory and recent delivery evidence. Validate the baseline catalog;
   unavailable data is not “None known.” Only exact, applicable authoritative
   baseline records support ignores or owned repairs.
2. Prepare complete `UNADMITTED_NATIVE_DRAFT` proposals without minting an ID.
   Include scope, baseline findings, one intended adequate tier with rationale
   and coverage evidence, and the applicable Regression Guard declaration.
   Read-only discovery/draft preparation does not require an application test run.
3. Every plan has `## Pre-existing failures to ignore` and `## Validation`
   sections. Validation names one `**Command:**`, concrete `**Why:**`,
   `**Coverage evidence:**` and `**Do not switch tiers:**`. Drafts describe an
   intended tier; admitted plans describe binding. The historical
   `**Do not escalate:**` spelling remains supported for existing consumers.
   A passing retry proves intermittency, not pre-existing provenance.
4. Before implementation or workloads, provision/reuse through
   `scripts/task-admission.mjs provision`, export its exact `TASK_PLAN_FILE`,
   `TASK_LOCAL_ID` and `TASK_PLAN_REVISION`, then run its read-only `check`.
   A filename, native Start, merge label or declaration guard is not admission.
5. Use the existing `amend` operation for authorized scope, contract or tier
   transitions. Preserve identity and old seals. Never edit sealed bytes or
   silently adopt current rules for historical work. Unknown mappings block only
   dependent work. Ordinary authorization/cancellation remain Agent duties;
   no custom native admission service or independent reviewer is required.

#### Bound validation and maintenance

Use `node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` or the registered
bound command with all three returned context variables. Wrong-tier or stale
context rejects before dispatch. Never use `--allow-no-plan` for task work;
the explicit no-plan route remains for authorized ad-hoc checks, remote CI and
owner-directed gate maintenance. Gate maintenance does not allocate a live ID,
rewrite the ledger, or turn its checks into ordinary task-tier PASS.

Stub repair is preparation-only and does not rewrite current sealed plans.
Validation stays scoped to its supplied plan; it never scans or rewrites the
ignored `.local/tasks/` archive. Archive review is explicit maintenance using
`--archive`. Temporary observations
do not authorize ignores. Baseline lifecycle rules are in
`docs/validation/failure-baseline.md`; the opt-in report is
`pnpm run maintain:validation-baseline`.

Task validation and completion evidence are locked to the same plan-selected
registered command. The successful terminal run ID is the completion gate; do
not start a separate broad completion run.

When the validation service cannot pass task context with its command ID,
`completion "$TASK_PLAN_FILE"` creates a durable handoff. It remains `pending`,
then `claimed` by the single accepted bound-tier run, then `finished` with that
run's result. Other tiers and duplicate starts reject; the handoff is not
consumed by a read or rejected start. A new completion request archives an
eligible prior handoff before creating the next one.

Explicit same-environment checkpoint resume and bounded failed-step diagnostics
use that existing dispatch and transport, not a second runner. Only the two
documented source-only checks are reusable; mutable/generation/package work
reruns. Never promote diagnostic retries into completion evidence, reopen a
passing lineage or infer cleanup from a missing lease/process.
See [supported recovery commands and retained proof](docs/validation/parts-id-bounded-retry-and-recovery.md).

---

## Checks: validation commands (formerly workflows)

Only the three long-running services are ordinary workflows: `artifacts/api-server: API Server`, `artifacts/parts-id: expo`, and `artifacts/mockup-sandbox: Component Preview Server`. The `Project` workflow is the single merge-gate entrypoint and runs `test-fast`. Every one-off check is a **registered validation command** (run via validation runs; these do not consume workflow slots). Do not recreate the removed one-shot workflow declarations.

### Validation tiers (consolidated runners)

Four tier commands run subsets sequentially via `scripts/run-tier.mjs`, with membership centralized in `scripts/validation-steps.mjs`, and are wrapped in the named-resource `scripts/serial-lock.mjs` (`validation`, `codegen`, `shared-test-results`, and `ports`). Task calls require `TASK_PLAN_FILE`; explicit ad-hoc calls must opt in with `--allow-no-plan`. Tiers are cumulative. Lock priorities use integers `1` through `9`, where `1` is highest precedence, `9` is lowest, and the default is `5`; priority reorders waiters only after the grace period. Fast work uses priority `1`, standard and standard-plus work uses `2`, and heavy work uses `3`. Standard-plus and heavy each have a 45-minute execution budget for their documented ~30-minute workloads. Lock budgets begin after acquisition, exclude queue wait, and stale/dead-holder recovery is always logged.

- **`test-fast`** — static checks only: `node-runtime`, `gate-guard`, task-scoped Failure Gate and Regression Guard repair/check steps, `tsc`, lint, config, port, and bundle-domain checks. (~5 min)
- **`test-standard`** — fast + codegen/spec/env checks, `failure-gate-contract`, and tests. (~20 min)
- **`test-standard-plus`** — standard + `schema-check`, `verify-fts`, `api-server-coverage`, `security-audit`, `post-merge-health-test`. Full quality signal without Playwright browser automation. (~30 min)
- **`test-heavy`** — standard-plus + `protected-map-concurrency` (the protected-map smoke step is heavy-only; no Playwright currently). Use for protected-map concurrency work or an explicitly justified full-tier verification, not for unrelated schema, API, auth, or multi-package work by default. (~30 min)

The table below keeps historical check names discoverable for targeted runs;
they are validation steps, not standalone workflows. Tier membership lives in
`scripts/validation-steps.mjs` and is executed by `scripts/run-tier.mjs` — keep
it in sync with this table when checks change. Note: `tsc` subsumes
`typecheck`, `typecheck-libs`, `canvas-typecheck`, `api-server-typecheck`, and
`parts-id-typecheck`, so tiers run only `tsc`.

| Old workflow name | Validation command | Tier |
|---|---|---|
| _(new)_ | `node-runtime` | fast (first step in every tier) |
| _(new)_ | `gate-guard` | fast (second step in every tier, after `node-runtime`) |
| _(new)_ | `plan-gate-fix` | fast (sealed/admitted plans: runs as a strict read-only check that can fail; unsealed draft plans: stub preparation only; ad-hoc no-plan: no-op) |
| _(new)_ | `plan-gate-check` | fast (strict Failure Gate lint) |
| _(new)_ | `plan-gate-stubs` | fast (stub-placeholder warning count; always exits 0) |
| _(new)_ | `regression-guard-fix` / `regression-guard` | fast (unsealed draft plans: declaration preparation then strict check; sealed/admitted plans: both run as strict read-only checks) |
| _(new)_ | `api-route-authorization-contract` | fast |
| _(new)_ | `skill-mirror-status-contract` | fast (retained read-only mirror status and privacy; projection retired) |
| _(new)_ | `port-authority-contract` | fast (isolated cleanup and serialization contract) |
| _(new)_ | `failure-gate-contract` | standard (focused integration contract) |
| `api-server-coverage` | `api-server-coverage` | standard-plus / heavy |
| `api-server-typecheck` | `api-server-typecheck` | fast (via `tsc`) |
| `bundle:domain-check` | `bundle-domain-check` | fast |
| `canvas-typecheck` | `canvas-typecheck` | fast (via `tsc`) |
| `codegen:check` | `codegen-check` | standard |
| `env:check` | `env-check` | standard |
| `privacy:check` | `privacy-check` | standard |
| _(new)_ | `privacy-check-contract` | standard |
| `lint` | `lint` | fast |
| `lint:mocks` | `lint-mocks` | fast |
| `parts-id-typecheck` | `parts-id-typecheck` | fast (via `tsc`) |
| `port-guard` | `port-guard` (one-shot scan, not a watcher) | fast |
| `post-merge-health-test` | `post-merge-health-test` | standard-plus / heavy |

| `schema:check` | `schema-check` | standard-plus / heavy |
| `security-audit` | `security-audit` | standard-plus / heavy |
| `spec:check` | `spec-check` | standard |
| `spec:check:tests` | `spec-check-tests` | standard |
| `test` | `test` | standard |
| `tsc` | `tsc` | fast |
| `tsconfig:check` | `tsconfig-check` | fast |
| `typecheck` | `typecheck` | fast (via `tsc`) |
| `typecheck:libs` | `typecheck-libs` | fast (via `tsc`) |
| `verify-fts` | `verify-fts` | standard-plus / heavy |

### Public release security boundary

The repository intentionally publishes application source and minimized
warehouse layout references only. Replit-hosted PostgreSQL, Object Storage,
Secrets, Clerk sessions, analytics, logs, support data, and uploaded catalog or
part files remain runtime-private. Never commit those values or files.

Read [the security policy](SECURITY.md), [the public data classification](docs/public-data-classification.md),
[the public release checklist](docs/public-release-checklist.md), and [the
GitHub protection status](docs/validation/github-protection-status.md) before
publishing source or layout changes. The public-repository boundary check is
the first-class `public-repository-boundary` step in `test-fast` and is run
through the existing GitHub validation tier; do not add a second workflow for
it.

### Port Authority contract

Development ports are declared once in `scripts/dev-ports.json`. Its workflow,
fallback, legacy, and cleanup sets are checked against the three service
workflow `waitForPort` values in `.replit` by `scripts/dev-port-contract.mjs`.
Run `bash scripts/check-hardcoded-ports.sh` before changing a service startup
command. `node scripts/free-dev-ports.mjs` is the workspace-wide cleanup
entrypoint; it delegates to `scripts/free-ports.mjs --all-dev`, sweeps only
explicitly registered ports sequentially, and refuses to report success while
a protected holder is still bound. Individual service startup and recovery
paths call the same `free-ports.mjs` worker for their registered port. The three
development startup commands add `--include-own-tree` immediately before
launching their replacement service so a prior sibling listener under the same
workflow supervisor can be removed. Do not use that override for production,
workspace-wide manual recovery, or unrelated cleanup calls. Neither entrypoint
scans or kills unregistered ports.

The native Parts ID fallback on port `8080` is an intentional compatibility
exception: `artifacts/parts-id/utils/devPorts.ts` still targets it when native
development bypasses the Expo workflow. The retired mappings `8082`, `8083`,
`22660`, and `22661` have no current workflow or artifact consumer and are not
registered for cleanup.

The port cleaner protects the caller's process tree, terminates only socket
owners discovered through `/proc`, escalates from SIGTERM to SIGKILL with
diagnostics, and confirms each port is free. Its default caller-tree refusal is
the required behavior outside the narrowly scoped development takeover above.
Production/deployment paths do not invoke the development sweep.

`scripts/serial-lock.mjs` uses the shared `1`-highest through `9`-lowest scale
described above, defaults to `5`, and applies priority only after the waiter
grace period. The codegen, shared-test-result, validation-tier, and port-check
callers all use that scale. Reentrant same-resource wrappers skip acquisition;
dead, reused, and stale-heartbeat holders can be reclaimed with loud diagnostics
only after positive worker finalization (or an explicit never-dispatched
reservation). Live over-age owners, legacy worker records and unknown cleanup
retain exclusion. Reclaim does not signal pre-existing workers. All work starts
behind a registration barrier in a Linux Python 3 subreaper, including reentrant
wrappers and individual harness steps. The existing Python module supplies the
standard-library dependency; validation probes the Linux capability before
queueing. Wrapped-command budgets begin only after acquisition; fast has a
15-minute budget, standard 30 minutes, and standard-plus/heavy 45 minutes.
Non-tier wrappers default to a finite two-hour execution budget, independently
of the live-owner max-hold warning. Critical helpers have a separate 10-second
execution deadline and finite supervised cleanup. Failed or unknown cleanup
retains the lease and private ownership state, never instructs manual deletion,
and returns non-success. The guard inode is persistent, but kernel lock
ownership is released automatically when its helper exits or is killed.

Explicit operator recovery is documented in
[`stale-lease-recovery.md`](docs/validation/stale-lease-recovery.md).
It requires the exact lease hash/token, reason and applicable owner instruction,
uses the same kernel guard, and preserves original evidence separately from
validation results. Current-boot local leases require the original supervisor's
complete-workload reaping evidence; explicit recovery can preserve an interrupted
final-state publication without recreating it. A lease written in a previous boot,
whose recorded owner and worker PIDs are absent, is proven quiescent under the
owner's policy: no process survives a boot, so no termination proof or fence is
required. The supported owner recovery command quarantines the lease, workers
directory and inhibition file into `.local/lock-recovery/<timestamp>/` with
`recovery.json`; `validationPass` remains false. Same-boot leases keep their
current rules; corrupt or unknown ownership remains blocked.
The [owner recovery route](docs/validation/owner-authorized-lock-recovery.md)
accepts requests regardless of age, missing historical receipts or environment
mismatch, inhibits new dispatch under the canonical guard, and can ask the
original enrolled supervisor to stop and publish new complete proof. Missing
safety capability is a denial retaining exclusion, not an authorization denial.
No retrospective host attester or effective resource fence is installed. Neither
ordinary task approval nor a stale heartbeat authorizes a force unlock.

The browser/e2e phase is skipped because the project has no active browser/e2e
test command or webServer harness. The generated-file phase applies and codegen
is serialized on the `codegen` resource. No app-owned live-update WebSocket
endpoint was found, so application heartbeat machinery is also skipped; the
preview's HMR transport remains owned by its dev-server supervisor. Runtime
health checks use `GET /api/healthz`, which reaches the Express backend and
requires a parsed `ok` or `degraded` status rather than accepting an SPA HTML
fallback.

## Admin Authorization

Admin endpoints require an authenticated Clerk session mapped to an approved application user with the `admin` role (`requireAppAuth` + `requireAdminAuth`/`requireApprovedAdminAuth`). Access does not depend on Clerk session MFA claims — an approved admin is authorized regardless of which second factors are present on their session. MFA remains available as a Clerk account-level setting but is not part of this application's authorization boundary.

> **Migration note:** admin routes previously enforced a second-factor (`amr`) claim by default and could be bypassed with `SKIP_ADMIN_MFA=true`. Both the enforcement and the bypass have been removed; that environment variable is no longer read.

**Admin enrollment:** Admins enable two-factor authentication through the Clerk account portal (Settings → Security → Two-step verification). The mobile app surfaces an Alert with a button to open the portal when MFA is required.

Relevant file: `artifacts/api-server/src/middlewares/requireAdminAuth.ts`

## shadcn/ui update runbook

The Canvas artifact (`artifacts/mockup-sandbox`) uses shadcn/ui scaffold files in `src/components/ui/`. These files are auto-generated and are **not** audited automatically when `shadcn add` is run or when a dependency (e.g. `recharts`, `input-otp`) is bumped.

**After any `shadcn add` or package bump that touches a shadcn dependency:**

1. Run `pnpm --filter mockup-sandbox run typecheck` and confirm it exits 0.
2. Fix any type errors before committing — scaffold files frequently use APIs that shift between package versions (e.g. recharts chart prop types, input-otp slot render props).

The workspace `tsc` validation step covers the Canvas package automatically in
the `test-fast` command used by the Project gate. Running the package check
locally before committing avoids a failed merge gate.

## User preferences

- **Tasks must never silently wait for user input.** If a task agent (or any
  agent) determines it needs information from the user mid-task, it must post
  the explicit question in the user-visible chat (e.g. via `user_query` or a
  plain main-chat message) before parking the task in an awaiting-input state.
  Do not pause on an internal-only prompt that the user cannot see — the user
  should always know exactly what is being asked of them and why.
- Terse, plain-language responses. No emojis, no flattery. Say what was done
  or what is blocked.
- Theme-aware colors in mobile UI; respect dark amber industrial theme.
