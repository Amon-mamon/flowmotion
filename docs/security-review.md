> **NOT READY (do not build or stub):** `docs/subscription.md` (plans, billing, credits) and `docs/n8n.md` (live testing in real n8n). Both are planned for later. Everything else in this file applies now.

# Security review

Written by `security-reviewer`. Each finding: `file` · `risk` · `severity` (high/medium/low) · `owner` · `fix` · `status` (open/resolved).

Checklist per run: path policy tests, secret scanner tests, no secret content in logs or storage, RLS tests, service role key only on the server, input validation, webhook signature check, prompt-injection handling, export safety, dependency audit.

## Phase 1.1 (2026-11-13) — branch selection, D-20 GitHub link fallback, Phase 1 auth/GitHub surface

Scope: `GET /api/github/authorize`, `GET /api/github/installations/callback`, `src/server/github/{state,user-auth,repo-access,app,push}.ts`, `src/server/installations.ts`, `GET /api/github/installations/:id/branches`, `POST /api/projects`, `src/lib/github/client.ts`, `src/schemas/github.ts`, webhook `push`, migration `20261113000000_phase1_1_project_branch.sql`, `src/features/auth/error-messages.ts`. Uncommitted Phase 2 code was only scanned for high-severity issues (none found; it has no worker steps yet).

Initial counts: high 1 · medium 1 · low 4. **After re-review (2026-11-13): open high 0 · medium 1 (S11-2) · low 2 (S11-6 accepted until D-21, S11-7). Release blocked by S11-2 until the RLS suite runs green.**

### S11-1 · high · resolved (verified by security-reviewer 2026-11-13; effective once migration 20261113120000 is applied)
- **file:** `src/server/github/user-auth.ts` (`listUserInstallations`), `src/app/api/github/installations/callback/route.ts`, `src/server/github/repo-access.ts` (`resolveCoveredRepo`), `src/app/api/github/installations/[id]/repos/route.ts`, `src/app/api/projects/route.ts`; contract section 6 / `security.md` section 3.
- **risk:** Ownership is proven at the installation level only, not per repository. Per GitHub's docs, `GET /user/installations` lists every installation in which the user can access **at least one** repository (owner, collaborator, or org member). After linking, everything uses the installation token or App JWT: the repos list shows every repo in the installation, and `POST /api/projects` plus the branches route only check that the installation covers the repo (`GET /repos/{o}/{r}/installation`). They never check that the GitHub user can read that repo. Example: an org installs the App on "All repositories". A member with read access to one repo links the installation and can then list the private repo names, add any private repo in the org, and (from Phase 2) receive its file paths, signals, masked findings, and recommendations. D-20 makes this worse because it binds **every** listed installation automatically, with no installation id chosen. Access is also never re-checked, so a user removed from the org or repo keeps the binding.
- **owner:** architect (contract and `security.md` change), then backend.
- **fix:** While the user token is still in memory in the callback, call `GET /user/installations/{id}/repositories` (paged, Zod-parsed) for each installation and store the accessible repo ids per `github_installations` row (new table with owner-only RLS, or a `bigint[]` column, in an append-only migration). Filter the repos list to that set. Require the repo id in `POST /api/projects`, the branches route, and (Phase 2) `analyze`. Refresh the set on every relink, and treat a missing set as "relink required". Simpler alternative: bind only installations whose `account` is the user's own GitHub account or an org where the user is an admin. Add tests for an org member whose access is limited to some repos.

### S11-2 · medium · open (fixed in code and verified by reading; stays open until the RLS suite runs green against local Supabase with all migrations)
- **file:** `tests/rls/rls.test.ts` (seed rows at lines ~71-77, FK test at ~283-290)
- **risk:** The required cross-user RLS suite (`security.md` section 5) is skipped in this environment ("no local Supabase", 67 skipped). Its `projects` and `analyses` seed rows also omit `branch`, which is `not null` after the Phase 1.1 migration. On a migrated database the seeds would fail with 23502, and the composite-FK test would get 23502 instead of the expected 23503. So the suite cannot currently verify owner-only access on the changed tables.
- **owner:** backend.
- **fix:** Add `branch: "main"` to the `projects` and `analyses` seeds and to the FK test insert. Run the suite against a local Supabase with all three migrations applied (`SUPABASE_TEST_*`) and record the result in `status.md` before the phase is marked done. Add a test that user A cannot read user B's `projects.branch` / `analyses.branch`.

### S11-3 · low · resolved (verified 2026-11-13)
- **file:** `src/app/api/github/installations/callback/route.ts` (no-state branch), `src/app/api/github/authorize/route.ts`
- **risk:** A cross-site top-level GET to the callback (or to `/api/github/authorize`) with no state starts the authorize hop. GitHub returns at once for a user who already authorized the App, and every installation reachable by the **GitHub identity in that browser** is bound to the **Flow Motion user in that browser**, with no user action or confirmation. Login CSRF into Flow Motion is not currently possible (Supabase PKCE, browser-side password sign-in), so this chain has no exploit today. On shared browsers, or if login CSRF appears later, it becomes account cross-linking, which S11-1 then turns into repo access.
- **owner:** backend (with architect for the contract wording).
- **fix:** For a no-state callback, redirect to `/dashboard?link=github` and let the user click "Link existing installation" instead of redirecting automatically. Alternatively, have `/api/github/authorize` refuse requests with `Sec-Fetch-Site: cross-site`. Show the linked GitHub account logins in the `connected=1` notice.

### S11-4 · low · resolved (verified 2026-11-13)
- **file:** `src/schemas/github.ts` (`repoFullNameSchema`), `src/lib/github/client.ts` (`encodeRepoPath`), `src/lib/github/app-client.ts`
- **risk:** `[A-Za-z0-9_.-]+` accepts `.` and `..` as the owner or name, and `encodeURIComponent` leaves them unchanged. So `repo=../meta` becomes `https://api.github.com/meta` after URL dot-segment normalisation, and `../x` with the `/branches` suffix becomes `/x/branches`. Calls stay on `api.github.com`, and every response is Zod-parsed (repo shape, then the GitHub-returned `full_name` is used for the coverage check), so there is no SSRF or bypass today. It is still path traversal within the GitHub API using our installation token or App JWT.
- **owner:** backend.
- **fix:** Reject segments equal to `.` or `..` in `repoFullNameSchema`, and in `encodeRepoPath` as defence in depth. Add a test.

### S11-5 · low · resolved (verified 2026-11-13)
- **file:** `src/app/api/github/authorize/route.ts`
- **risk:** When rate limited, `enforceIpLimit` throws and `withApi` returns a JSON 429 to a browser navigation. This is inconsistent with the callback's redirect-on-every-failure rule, and the user sees raw JSON. The message itself is generic, so nothing leaks.
- **owner:** backend.
- **fix:** Catch `RATE_LIMITED` and redirect to `/dashboard?error=github`, as the callback does.

### S11-6 · low · open (accepted until the D-21 launch gate, D-23)
- **file:** `src/features/auth/components/signup-form.tsx`, `src/features/auth/error-messages.ts`
- **risk:** The UI mapping is correct. Only `over_email_send_rate_limit` (project-wide, not tied to an address) and `over_request_rate_limit` get their own copy, and everything else is generic. But the browser calls Supabase directly, so while "Confirm email" is off, signing up with an existing address returns `user_already_exists`, which is visible in the network response. A new address returns a session. Either way, account existence can be enumerated outside the UI.
- **owner:** owner / architect (D-21 launch checklist).
- **fix:** Keep D-21 as a hard launch gate. With "Confirm email" on, Supabase returns an obfuscated user for existing addresses. Confirm that behaviour on the hosted project before real users.

### Verified, no finding
- State: 32-byte random value, cookie `<userId>.<state>`, httpOnly, `secure` on https APP_URL, `sameSite=lax`, path `/`, 10-minute max-age. User and state are compared in constant time. The cookie is cleared on every callback outcome (including rate limit, bad query, and internal errors). `code` is never used without a verified state. A query `installation_id` is only a filter and is rejected if it is not in the user's list. Nothing is bound on any failure path. The user token stays inside `resolveUserInstallations` and is never stored, logged, or returned. Errors log the operation and status only.
- Redirects use fixed paths on `APP_URL`. `redirect_uri` is built from `APP_URL`, so there is no open redirect.
- Branches route and `POST /api/projects`: session check, rate limit, uuid param, installation row looked up with the RLS session client plus `user_id` (IDOR returns `NOT_FOUND` / `VALIDATION_ERROR`), coverage via the App JWT. Every GitHub response is Zod-parsed (branch list items, single branch with a 40-hex sha, repo). The stored branch is GitHub's `name`. Branch names are encoded per segment, and the schema blocks `..`, `.`-prefixed segments, `//`, `\`, control characters, `?`, and `@{`. `%` is double-encoded. The composite FK keeps projects on the same user's installation.
- Webhook: HMAC-SHA256 over the raw bytes before decoding, constant-time compare, empty secret rejected. Push matching uses the exact `refs/heads/<branch>`, scoped to projects whose installation row has the event's GitHub id. Updates write only `last_commit_sha` and `stale`.
- Migration: append-only, the Phase 0/1 files are unchanged, there are no grant or policy changes, and `projects`/`analyses` keep owner-only select with no client writes.
- Secrets: `.env`, `.env.*` are git-ignored; only `.env.example` is tracked (not opened). No service role or secret env in client code. `NEXT_PUBLIC_*` hits are scanner patterns and fixtures only.
- `npm audit`: 3 low (deepmerge via the `shadcn` CLI devtool, GHSA-gcqx-w48m-w2h4), no high or critical.
- Tests: `vitest run` reports 354 passed and 67 skipped (the RLS suite, see S11-2). D-20 callback paths, the authorize cookie and URL, the branch schema, and route ownership and coverage are covered.
- Note (not security): `installationCallbackQuerySchema` requires `code`. If the GitHub App setting "Request user authorization (OAuth) during installation" is off, the `/api/github/install` round trip returns no `code` and always ends in `?error=github`. Confirm that setting is on, or send the no-code-with-state case to `/api/github/authorize`.

### S11-7 · low · open
- **file:** `supabase/migrations/20261113120000_phase1_1_repo_access.sql` (`link_github_installations`, the `perform ... for update` line)
- **risk:** The per-user serialisation only locks rows that already exist. If a user has no `github_installations` rows, two concurrent callbacks from different GitHub accounts both pass the `github_account_mismatch` check. Each then inserts rows with a different `github_user_id`, which breaks D-22's "one GitHub account at a time" rule. Triggering this needs two valid state cookies for the same Flow Motion user (two browsers, both the user's own), so no other tenant is exposed. Each repo set is still the one GitHub evaluated for the account that linked it.
- **owner:** backend.
- **fix:** In a new, later migration (D-19), add `perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));` at the start of the function, replacing or alongside the row lock, via `create or replace function`. Not a release blocker.

## Phase 1.1 security fixes — re-review (2026-11-13)

Verified against the code, not the status fields. `vitest run`: 416 passed, 76 skipped (the RLS suite, no local Supabase).

- **S11-1, end to end:** an org member can no longer reach repo B.
  - The callback (`resolveUserAccess` in `src/server/github/user-auth.ts`) gets the user token, calls `GET /user`, `GET /user/installations`, then `GET /user/installations/{id}/repositories` for each installation (paged, Zod-parsed, names failing `isValidRepoFullName` dropped and counted). The token is a local variable inside that function. It is never returned, stored, or logged; errors carry the operation and status only.
  - The repos list now reads `github_installation_repos` only, with no installation-token call.
  - The branches route and `POST /api/projects` call `requireRepoAccess` before minting a token or making any GitHub call. That check covers ownership through the RLS session client plus `user_id`, the 24 h freshness rule (`needsRepoRefresh`), and an exact case-insensitive name match (ILIKE with escaped wildcards, then an exact lowercase compare). `resolveCoveredRepo` then requires GitHub's repo `id` to equal the access row's `repo_id`, and the App JWT coverage check still applies. The project stores `repo_id`.
  - Tests that would fail if the check were removed: `tests/server/repo-access-flow.test.ts` "repo b of the same installation is refused with no GitHub call for it". It uses the real route handlers, and its GitHub mock does serve repo B, so removing the check would yield 200/201 and GitHub calls. Also `tests/server/routes-ownership.test.ts`: inaccessible repo, stale set (25 h), never-synced set, and repo id mismatch.
  - **Phase 2 gate:** `POST /api/projects/:id/analyze` is not built yet. It must call `requireRepoAccess` by `projects.repo_id` (contract section 6). The Phase 2 security review must confirm this.
- **`link_github_installations()`:** checked the following.
  - It is `security definer` with `set search_path = ''`, and every relation is schema-qualified.
  - `execute` is revoked from `public`, `anon` and `authenticated` and granted to `service_role` only. The RLS suite asserts the client cannot call it.
  - It validates its arguments. The account-mismatch check runs before any write and raises, so the whole call rolls back and nothing is bound. The callback maps this to `?error=github_account`.
  - Each listed installation's repo set is deleted and then re-inserted (replace, not merge). Unlisted rows of the user are cleared and get `repos_synced_at = null`. An empty list only clears.
  - `p_user_id` always comes from the server session, and the installations come from GitHub's answer for this user's token, so it cannot bind another user's installation.
  - `on conflict on constraint github_installations_user_id_installation_id_key` matches the name Postgres generated for the Phase 1 inline unique. `#variable_conflict use_column` is placed correctly, and `xmax = 0` is valid.
  - Gap: S11-7.
- **Webhook `installation_repositories`:** only processed after signature verification. The payload is Zod-parsed. On `removed`, repo ids are deleted from every user's set for the installation rows with that GitHub id. On `added`, nothing happens.
- **S11-3:** a no-state callback redirects to `/dashboard?link=github` without using `code`. `/api/github/authorize` refuses `Sec-Fetch-Site: cross-site` before setting any cookie. Residual: `same-site` (a sibling subdomain) is allowed, which is acceptable while APP_URL's registrable domain hosts nothing else.
- **S11-4:** the owner segment is `[A-Za-z0-9-]+`, the name segment is `[A-Za-z0-9._-]+`, the maximum is 140 characters, and neither segment may be `.` or `..`. The same rule is enforced in `encodeRepoPath`, the DB check constraint, and on GitHub items before they are stored.
- **S11-5:** a rate-limited `/api/github/authorize` or `/api/github/install` now redirects to `/dashboard?error=github`.
- **Migration safety (hosted DB with baseline, Phase 1 and 20261113000000 applied):**
  - The script is append-only (the earlier migration files are unchanged per `git diff`) and re-runnable: `if not exists` guards, duplicate-guarded constraints, `create or replace function`, and `drop policy if exists`.
  - New columns are nullable with no backfill, so it is safe on existing rows. Pre-D-22 rows simply need a refresh.
  - The new table has RLS enabled with a single owner-only `select` policy. It runs `revoke all from anon, authenticated` and then `grant select to authenticated` only, which also overrides Supabase's default privileges.
  - The composite FK `(installation_id, user_id)` points to `github_installations(id, user_id)` with cascade. No existing grant or policy is widened.
  - It runs as a single script in the Supabase SQL Editor.

## Phase 2 (2026-11-13) — analysis pipeline, worker, analyze/analyses/findings/recommendations routes

Scope: working tree at `658616f` plus the uncommitted Phase 2 files: `src/lib/security/**`, `src/lib/analysis/**`, `src/lib/jobs/**`, `src/server/jobs/**`, `src/server/analyses.ts`, `src/server/daily-cap.ts`, the analyze, analyses, findings, recommendations and project routes, `src/features/analysis/**`, `supabase/functions/worker` + `import_map.json`, `supabase/migrations/20261114000000_phase2_analysis.sql`, `supabase/manual/phase2_cron.sql`, and the diffs in `src/lib/env.ts`, `src/server/github/user-auth.ts`, `src/schemas/github.ts`, `.env.example` (names only).

Counts: high 0 · medium 2 (S2-1, S2-2) · low 5 (S2-3..S2-7). S11-2 (RLS suite never run) is still open. **Release blocked** by S2-1, S2-2 and S11-2. The owner can safely apply `20261114000000` and run an analysis of their own repository now with `ANALYSIS_MODEL=disabled`. Do not enable AI (Phase 2b) until S2-2 and S2-5 are fixed.

### S2-1 · medium · verified (re-review 2026-11-22; fixed by backend 2026-11-13)
- **file:** `src/app/api/projects/[id]/analyze/route.ts` (calls `requireRepoAccess` with `repoId`), `src/server/github/repo-access.ts` (`requireRepoAccess` / `evaluateRepoAccess` match on `repo_id` only), `src/lib/jobs/analyze.ts` (`stepValidate`, `stepSelect`, `stepFetch` fetch by `project.repo_full_name`), `src/lib/jobs/supabase-db.ts` (`ProjectRef` has no `repo_id`).
- **risk:** Authorization and data access use different repo identifiers. The analyze gate proves that the user can access repo **id** `projects.repo_id`. The worker then reads the tree and blobs of repo **name** `projects.repo_full_name` with an installation token, and it never checks that this name still resolves to that id. Example: the user added `org/api` (id 1) earlier. The org renames it to `org/api-legacy` and creates a new private `org/api` (id 2) that this user cannot see, in the same "All repositories" installation (a common pattern). On the next refresh, id 1 is still in the user's set under its new name, so analyze passes. The worker then fetches `org/api`, which is now repo 2, and the user receives repo 2's file paths, signals, masked findings, commit SHA and, once AI is on, recommendations. This is the cross-repo IDOR that D-22 was meant to close.
- **owner:** backend.
- **fix:** (1) Add `repo_id` to `ProjectRef` / `getProject`. In `stepValidate`, call `GET /repos/{o}/{r}` (already wrapped as `getInstallationRepo`) and require `id === projects.repo_id`. Otherwise end with `GITHUB_ACCESS_LOST` (non-retryable) before any tree or blob read. (2) As defence in depth, the analyze route also requires `access.repo_full_name.toLowerCase() === project.repo_full_name.toLowerCase()`, else `GITHUB_REFRESH_REQUIRED` (contract section 6 note via architect). (3) Add a worker test where the name resolves to a different id and no tree or blob is fetched.

### S2-2 · medium · verified (re-review 2026-11-22; fixed by backend 2026-11-13)
- **file:** `src/lib/security/secret-scanner.ts` (the `high-entropy assignment` detector at ~line 271 requires a quoted value; provider detectors at lines 159-292).
- **risk:** `security.md` section 2 requires detecting "generic high-entropy strings next to words like key, token, secret, password". The generic detector only fires on **quoted** values. Unquoted assignments are the normal form in exactly the files most likely to hold real secrets: `.env.example` (the one env file the policy deliberately reads, `API_KEY=...`), docker-compose `environment:` lists, YAML configs (`password: ...`) and shell exports. Common key formats with no specific detector also pass: OpenAI `sk-...`/`sk-proj-...`, Anthropic `sk-ant-...`, SendGrid `SG.`, npm `npm_`, GitLab `glpat-`, Supabase `sb_secret_`. Today (AI off) the result is a missed finding in a security product. Once AI is on (Phase 2b, OpenRouter free endpoints that may log or train), these values are **not redacted** and go to the provider, which violates "`[REDACTED]` replaces it in anything sent to the model".
- **owner:** architect (widen contract section 11 Phase 2 item 4 from "quoted" to quoted or unquoted) then backend.
- **fix:** Add an unquoted variant: `NAME\s*[:=]\s*VALUE` at line start or after `export ` / `- `, where VALUE is 20+ non-space, non-quote, non-`#` characters, with the same name, placeholder and entropy rules. Also add prefix detectors for `sk-ant-`, `sk-proj-` / long `sk-` keys, SendGrid `SG.x.y`, `npm_`, `glpat-` and `sb_secret_`. Add positive and negative tests for `.env.example`, compose and YAML lines. This is a gate before any AI provider is enabled.

### S2-3 · low · verified (re-review 2026-11-22; fixed by backend 2026-11-13)
- **file:** `src/lib/analysis/extractors/util.ts` (`lineOf`, called from `signal()` for every regex match before dedupe), `src/lib/jobs/worker.ts` (`withTimeout`).
- **risk:** `lineOf` rescans the file from offset 0 for every match. Measured: one 200 KB file with 10,000 `process.env.X` lines takes **6.1 s** for a single extractor. A batch of 25 such files keeps the CPU busy for minutes. `withTimeout` cannot interrupt synchronous work, so the 20 s step budget is not enforced. Under the D-26 local runner this blocks the whole `next dev` event loop. On the Edge Function it exhausts the CPU limit and the job crash-loops until `max_attempts`. The repo content controls this (a user's own repo, bounded by daily caps), so impact is availability only.
- **owner:** backend.
- **fix:** Compute line starts once per file and binary-search them, as `secret-scanner.ts` already does. Cap the matches per extractor per file (for example 500) before building signals.

### S2-4 · low · verified (re-review 2026-11-22; fixed by backend 2026-11-13)
- **file:** `src/lib/analysis/validity.ts` (`pickManifestPaths`), `src/lib/jobs/analyze.ts` (`stepValidate`).
- **risk:** `pickManifestPaths` accepts `reason === "extension"` so that `requirements.txt`, `go.mod`, `pom.xml`, `Pipfile` and `build.gradle` pass. `classifyPath` returns `extension` before it checks size, so these manifests are never size-checked. The comment says "Size is checked by the caller", but `stepValidate` does not check it. Up to 15 manifests of any size (GitHub's blob API serves up to 100 MB) are downloaded, base64-decoded and parsed in memory. That is a memory and CPU exhaustion vector in the worker.
- **owner:** backend.
- **fix:** In `pickManifestPaths`, also drop entries with `size > MAX_FILE_BYTES`. Add a test.

### S2-5 · low · verified (re-review 2026-11-22; fixed by backend 2026-11-13; was: becomes medium when AI is enabled)
- **file:** `src/lib/jobs/worker.ts` (state cleared only in `endJob` and on `done`), `supabase/migrations/20261114000000_phase2_analysis.sql` (no job retention), D-25 (cron optional).
- **risk:** `jobs.state` is cleared only when a job reaches `done` or `failed` while the worker still holds the lock. A chain that breaks (failed self-call, no `pg_cron`, user closes the tab) leaves the job `queued` forever, with no TTL. Its state holds selected paths, blob SHAs, masked findings and signals. With AI on it also holds up to about 300k characters of **redacted source snippets**. That contradicts `security.md` section 3 "Delete temporary text when the analysis ends" and section 7 "source retained in jobs". It also blocks re-analysis of the project until someone polls.
- **owner:** backend (with architect for the retention rule).
- **fix:** Add a service-role function that fails any active job not updated for 24 h: set `status = 'failed'`, `state = '{}'`, mark the analysis `failed`/`INTERNAL`, and schedule it with the existing purge cron. Also run it opportunistically from `claim_job()` or the poll kick so it works without `pg_cron`. Required before Phase 2b.

### S2-6 · low · verified (re-review 2026-11-22; fixed by backend 2026-11-13)
- **file:** `supabase/config.toml` (`[functions.worker] verify_jwt = false`), `supabase/functions/worker/index.ts`, `src/server/jobs/trigger.ts`, Vault `worker_token`.
- **risk:** The worker bearer **is** the service-role key, and it is copied into Vault, the Next env and the Edge self-call. Anyone who can read `vault.decrypted_secrets` or the `pg_net` request queue gets full database bypass, not just "run one worker step". The function is also publicly invocable (`verify_jwt = false`), so unauthenticated callers each cost an invocation even though they are rejected with 401. The compare itself is correct: constant time, empty key rejected, length-independent loop.
- **owner:** architect (contract section 10), then backend.
- **fix:** Use a dedicated random `WORKER_TOKEN` (function secret + Vault + server env) instead of the service-role key for the worker endpoint, and keep the constant-time compare. Note (functional): if the project uses the new `sb_secret_...` API keys, the `SUPABASE_SERVICE_ROLE_KEY` injected in the Edge runtime may differ from the Next env key, and every trigger will 401. Verify on deploy.

### S2-7 · low · verified (re-review 2026-11-22; fixed by backend 2026-11-13)
- **file:** `src/lib/security/path-policy.ts` (`DENY_SEGMENT_GLOBS`, `ALLOWED_EXTENSIONS`); `security.md` section 1 deny list.
- **risk:** Several well-known credential files pass the deny list through allowlisted extensions, are fetched, and rely only on content scanning (see S2-2). Examples: `.yarnrc.yml` (`npmAuthToken`), Composer `auth.json` (GitHub/GitLab tokens), `*-firebase-adminsdk-*.json` (service-account JSON not matching `service-account*.json`), `appsettings.Production.json` (connection strings) and `wp-config.php` (DB password, salts).
- **owner:** architect (deny list), then backend.
- **fix:** Add `.yarnrc.yml`, `auth.json`, `*adminsdk*.json`, `appsettings.*.json` and `wp-config.php` to the deny list with path-only findings. Add tests.

### Verified, no finding
- **Path policy before fetch:** `selectFiles` classifies every tree blob, and only `selection.selected` is fetched. Denied, extension, size and cap files are counted and never fetched (worker test "no file fetched beyond manifests"). Validate-step manifests pass the deny list first (size gap S2-4).
  - Normalisation handles `\`, `./`, `.`, `..` and root escape (denied). Deny globs are case-insensitive per segment. The `.env.example` exception is exact and case-sensitive, and the file is still scanned.
  - Required tests exist: `./.env`, `a/../.env`, `sub\.env`, `.ENV`, `.ENV.EXAMPLE`, `.env.example.bak`, `.env.sample`, subdirectory `.env.example`, and scanner on `.env.example`.
  - Blobs are fetched by tree SHA (validated `^[0-9a-f]{40,64}$`), never by path, so path tricks cannot redirect a fetch.
  - Symlinks (mode 120000) return their target string, not the target file. Submodules (`type: commit`) are filtered out. Git paths are literal, so there is no URL-decoding surface.
- **Scanner placement and redaction:** `stepFetch` scans every fetched file before extraction or storage. Only the redacted text reaches the extractors and snippets, and snippets are kept only when AI is enabled. Masking is at most 2+2 characters, or the type only under 12 characters. Findings are masked before `jobs.state`. The worker test "never writes raw secrets or file text into job state, and never logs them" covers this. Manifest text is parsed in memory only.
- **Job state and logs:** state is cleared on `done` and on every `endJob`, and the findings array is emptied after `detect`. `jobs.state` has no client column grant, and routes never select it (test). Worker and Edge logs carry ids, steps, counts, codes and error names. Supabase and GitHub errors carry codes and statuses only. The Anthropic adapter errors carry the status only.
- **Prompt injection:** the system prompt declares the delimited content to be data. `</repo_file` and `</signals` inside text are escaped, path attributes are escaped, and signals JSON escapes `<`. The model call has no tools. Output goes through the per-item Zod `recommendationDraftSchema` (plain text, no control characters, length limits). `source_files` is limited to sent paths, and credentials and node types are allowlisted. The UI renders every field as JSX text. There is no `dangerouslySetInnerHTML` in `src/`, and the only links are fixed app routes.
- **No SSRF, no execution:** outbound calls go only to `GITHUB_API_URL`, `api.anthropic.com` (constant), and the Supabase URL from env. Repo names, branches and SHAs are validated and encoded. No `child_process`, `eval` or `new Function` exists, and nothing from the repo is installed or run.
- **Analyze route:** order is session → Origin → 10/min → uuid → project owned (RLS client + `user_id`) → installation present → `requireRepoAccess` (fresh set, before any GitHub call or insert) → active check → daily cap (consumed last) → insert → trigger → audit. Tests cover each branch. Gap: S2-1.
- **Read routes:** analyses, findings and recommendations use the session client plus `user_id`. `?analysisId` must belong to this project and user, otherwise `NOT_FOUND` (tests). The poll kick reads only non-state job columns of the owner's job.
- **Daily cap and rate limits:** `daily:analyze:<uid>:<UTC day>` through `rate_limit_hit` (service role), which fails closed on DB error. Every Phase 2 route applies the per-user limit, and analyze applies the 10/min `heavy` limit.
- **Local worker (D-26):** `runsWorkerLocally()` is `NODE_ENV !== "production"`. `next start` and Vercel are `production`, so deployed apps POST to the Edge Function. The residual (non-standard `NODE_ENV`) is accepted in D-26.
- **Worker endpoint:** POST only. The bearer is compared with `timingSafeEqualString` (length-independent loop), and an empty key is rejected. The self-call reuses the same bearer (see S2-6).
- **Migration `20261114000000`:**
  - Additive and guarded (`if not exists`, `duplicate_object`, `create or replace`). It creates no extensions or cron jobs, and the cron script lives outside `migrations/`.
  - `claim_job`, `purge_rate_limits`, `kick_worker` and `link_github_installations` are all `security definer` with `search_path = ''`, use schema-qualified names, have `execute` revoked from `public`, `anon` and `authenticated`, and are granted to `service_role` only. The RLS suite asserts this, but the suite is skipped (S11-2).
  - `kick_worker` reads Vault at call time and no-ops without `pg_net` or the secrets.
  - No grant or policy is widened: the new columns inherit the existing owner-only table `select`, and the `jobs` column grant still excludes `state`.
  - The S11-7 advisory lock is present, so S11-7 is resolved once the migration is applied.
- **Secrets in repo/bundle:** `.env` and `.env.*` are git-ignored, and only `.env.example` is tracked. No secret env name is referenced in client code; the `NEXT_PUBLIC_SERVICE_ROLE_KEY` strings are finding-evidence fixtures. `admin.ts` and `env.server.ts` import `server-only`.
- **`npm audit`:** 3 low (deepmerge via the `shadcn` CLI devtool, GHSA-gcqx-w48m-w2h4), no high or critical.
- **Tests:** `vitest run` from `C:\Users\amon\Desktop\flowmotion`: 801 passed and 80 skipped (the RLS suite, including the new Phase 2 RLS cases, so S11-2 stays open). The global fetch guard blocks the network in all tests.

## Phase 2 review fixes — re-review (2026-11-22)

Scope: only the fixes for S2-1..S2-7 and the security-relevant code-review items R2-1, R2-2, R2-3, R2-5, R2-6, at commit `9edaa60` (HEAD `3f865e5` changes docs only). This is not a new full Phase 2 review. Inputs: D-26..D-32, contract section 11 "Phase 2 review fixes", `20261114120000_phase2_review_fixes.sql` (the owner has applied it on hosted Supabase with no errors), and the files and tests listed in the task.

Commands (macOS, `/Users/vince/Desktop/flowmotion`): `npx vitest run` gave 44 files passed and 1 skipped, with 923 tests passed and 83 skipped (the RLS suite, so S11-2 stays open and is not re-litigated here). `npm audit --omit=dev` found 0 vulnerabilities. I also probed the scanner with a throwaway script in the session scratchpad, not in the repo.

Counts (new): high 0 · medium 0 · low 2 (S2R-1, S2R-2). Every S2-x item is **verified**. R2-1, R2-2, R2-3, R2-5 and R2-6 are **verified** (their status lives in `docs/review.md`, which only the code-reviewer edits). **Release is still blocked by S11-2 only** (the RLS suite has never run, and it now also holds the R2-3 `claim_job` / `expire_stale_jobs` cases). From the security side, Phase 2 can be marked done. **Phase 2b is unblocked**, with the S2R-2 condition below.

### Per-item verdicts
- **S2-1 · verified.** `ProjectRef` and `getProject` now carry `repo_id` (`src/lib/jobs/supabase-db.ts:34-40,86-94`). `stepValidate` mints the token, then calls `getRepoId` (`GET /repos/{o}/{r}`) and throws `accessLost()` (non-retryable `GITHUB_ACCESS_LOST`) when `project.repo_id` is null, the repo returns 404, or the ids differ. This happens before any branch, tree or blob read (`src/lib/jobs/analyze.ts:146-149`). The route requires `access.repo_full_name.toLowerCase() === project.repo_full_name.toLowerCase()`, else `GITHUB_REFRESH_REQUIRED`, before `setProjectRepoId` and before any insert (`src/app/api/projects/[id]/analyze/route.ts:42-47`). Tests: a mismatched id produces no branch, tree or blob call, a null `repo_id` fails, a 404 fails (`tests/lib/jobs/worker.test.ts:365-392`), and the route name mismatch is covered (`tests/server/analysis-routes.test.ts:302`). Residual check: `select` and `fetch` still address GitHub by name, but only by the commit SHA and blob SHAs taken from the validated repo. Git objects are content-addressed, so a rename-swap after `validate` can at worst produce a 404, never another repo's content. A legitimate rename follows GitHub's redirect to the same id and still passes.
- **S2-2 · verified (fix complete; one low regression, S2R-1).** The unquoted rule is limited to `.env.example`, YAML, TOML, `Dockerfile`, `Procfile` and workflows, and it handles `export ` and `- ` prefixes (`secret-scanner.ts:417-423`). Dockerfile `ENV`/`ARG` has its own rule (`:424-430`). There are provider patterns for `sk-ant-`, `sk-or-`, `sk-`/`sk-proj-`/`sk-svcacct-`, `SG.`, `npm_`, `glpat-`, `sb_secret_`, Twilio, Mailgun, Resend and Postmark, and the service-role JWT is detected (`:386-409`, `:359`). The name list is widened. One shared placeholder rule applies to every value-bearing match (`:531-533`). The probe confirmed the following are found and redacted: `.env.example` `API_KEY=<hex>`, `export AUTH_TOKEN=…`, compose list (`- DB_PASSWORD=…`) and map (`SECRET_KEY: …`) forms, YAML with a trailing `# comment`, `key:value` without a space, CRLF lines, TOML quoted values, and `sk-proj-` in source and in `.env.example`. Placeholders (`your-…`, `changeme`, `${…}`, a bare `OTHER_VAR`) are skipped. No raw values leak: evidence is the type only below 12 characters, else at most 2+2 characters; public-variable evidence is the name only; redaction replaces exactly the accepted spans. The unquoted coverage matches what the path policy fetches: no `.sh`, `.ini`, `.properties` or `.conf` files are allowlisted, so none goes unscanned for unquoted values.
- **S2-3 · verified.** `lineOf` binary-searches line starts that are computed once per text (`extractors/util.ts:16-40`). `collect` stops after 500 matches, and `extractSignals` slices each extractor's output to 500 (`util.ts:79-82`, `extractors/index.ts:53`). The cache holds only the redacted text of the current file, in process memory.
- **S2-4 · verified.** `pickManifestPaths` drops `size > MAX_FILE_BYTES` before `classifyPath`, so manifests without an allowlisted extension are capped too (`validity.ts`).
- **S2-5 · verified.** `expire_stale_jobs()` fails `queued`/`running` jobs whose `updated_at` is older than 1 hour. It sets `state = '{}'` and `JOB_EXPIRED`, clears the lock, and fails the referenced active analysis (with `finished_at`) or the generating flow. It is `security definer` with `search_path = ''`, its names are schema-qualified, `execute` is revoked from `public, anon, authenticated` and granted to `service_role` (migration `20261114120000:11-62`). `jobs_set_updated_at` bumps `updated_at` on every job write (`20261110120000:202-206`), so a healthy chain (largest backoff 240 s) never comes near the TTL. Callers: the start of every `claim_job()` (Edge Function, cron tick, local runner), the analyze route before the active check (`route.ts:49-50`; a DB error fails closed with 500), and the poll kick, which then re-reads the analysis (`trigger.ts:129-133`, `analyses/[id]/route.ts:23-28`). `JOB_EXPIRED` is in the schema. The residual "no cron and no traffic" case is accepted in D-29.
- **S2-6 · verified.** No code path sends the service-role key as a bearer any more. `trigger.ts:39-51` sends `WORKER_TOKEN` and skips the call (logging a code only) when it is unset. The Edge Function authorizes with `isWorkerRequestAuthorized` before reading any other config. That function fails closed when the token is missing or shorter than 64 characters (after trim) and compares with the constant-time `timingSafeEqualString` (`worker-auth.ts:11-20`, `timing-safe.ts:7-17`). The self-call sends `WORKER_TOKEN` (`worker/index.ts:65-68`). The env schema requires `WORKER_TOKEN` (min 64) only when `NODE_ENV=production`, and an empty `.env.example` placeholder is read as missing (`env.ts:48,92-95,117-121`). `kick_worker` still reads Vault `worker_token`, and the comments in `phase2_cron.sql` and `.env.example` say "never the service-role key". **Owner check (cannot be verified from code):** the Vault `worker_token` value has been replaced with the new token. Nit, no finding: the self-call sends the untrimmed secret while the compare trims, so a secret saved with leading whitespace would 401 its own self-call (functional only).
- **S2-7 · verified.** `.yarnrc.yml`, `auth.json`, `credentials.json`, `.htpasswd`, `.pgpass`, `wp-config.php` and `*.p8` are in `DENY_SEGMENT_GLOBS` (case-insensitive per segment). Path-only findings exist for them, with `auth.json` limited to the root and `.composer/`, and `locales/en/auth.json` is denied with no finding (`tests/lib/analysis/review-fixes.test.ts:65-97`).
- **R2-1 · verified.** `runOnce` ends the job with `INTERNAL` and cleared state when `job.step === "ai" && job.attempts > 2`, before `getProject` or any model call (`worker.ts:105-109`). Advancing into `ai` resets `attempts` to 0 and each claim increments it, so a crash or re-claim gives at most claims 1 and 2 with a model call. The catch path's `aiExhausted` covers failed calls, and a lost lock is re-claimed at `attempts + 1`. The test crashes after every billed call six times and asserts `model.calls.length <= 2` (`worker.test.ts:394-412`).
- **R2-2 · verified.** `claim_job(p_worker_id text, p_user_id uuid default null)`: the old `claim_job(text)` is dropped first, so no overload is ambiguous. It is `security definer` with `search_path = ''`, validates the worker id, and applies `p_user_id` to both the stale-lock re-queue and the claim. `execute` is revoked from `public, anon, authenticated` and granted to `service_role` only (migration `:64-128`). The local runner always sets `claimUserId` from the session user (`local-runner.ts:54-65`), and `drainLocal` refuses to run without one (`:69-73`). `triggerWorker` and `pollKick` pass the session user. The Edge Function passes none. Tests: the runner never claims without a user id, another user's due job is not claimed, and two users' loops stay separate (`tests/server/local-runner.test.ts:46-87`). The scope is limited to the local runner; see S2R-2 for the Edge Function in Phase 2b.
- **R2-3 · verified (code).** The worker tests cover the stale-lock resume and the end of a crash loop (`worker.test.ts:414-438`). The RLS suite has `claim_job` / `expire_stale_jobs` cases, including the `p_user_id` filter, the 61-minute expiry, and service-role-only access (`tests/rls/rls.test.ts:342-419`). They are still skipped (S11-2).
- **R2-5 · verified.** `assertActive` runs at the start of `progress()` and before every direct `deps.db` write in the steps (`updateProject`, `replaceFindings`, `insertUsageEvent`, `replaceRecommendations`). `stepFetch`, `stepSelect` and `stepScan` write only through `progress()`. The worker test asserts that no writes follow a timeout (`worker.test.ts:440-456`).
- **R2-6 · verified.** `detect` writes `runAi ? skippedBudget : 0` and `persist` writes `aiEnabled && !aiSkipped ? skippedBudget : 0`. `stepAi` sets `aiSkipped` when the model is gone (`analyze.ts:300-318,393-397`). Test at `worker.test.ts:458-468`.

### S2R-1 · low · verified (Phase 2b, 2026-11-22) — scanner regressions introduced by the D-28 placeholder and length rules
- **file:** `src/lib/security/secret-scanner.ts:169-181` (`isPlaceholderValue`, the `bareName` and "contains" rules), `:414` (quoted rule `([^"'\`\s]{1,512})\2`), `:420` (unquoted rule `{1,512}`).
- **risk:** Three changes make the generic rule miss values that the pre-fix scanner (at `658616f`) caught. Each missed value is neither reported nor redacted, so once AI is on it reaches the provider.
  - (a) The new bare-variable-name placeholder `^[A-Z][A-Z0-9_]*$` also matches real secrets that are uppercase alphanumeric. Probe results: `TOTP_SECRET=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` (base32 TOTP seed) in `.env.example`, `LICENSE_KEY=A7F3K9Q2M8X4P1Z6R5T0B3N7`, YAML `auth: ABCD1234EFGH5678IJKL9012MNOP`, and quoted `const apiKey = 'ABCD1234EFGH5678IJKL9012MNOP'` all return no finding and stay in the redacted text. The old quoted rule caught the last one.
  - (b) The quoted rule now needs the closing quote within 512 characters. The old rule was `{20,}`. A quoted secret longer than 512 characters (a long base64 key or token) is not matched at all. The unquoted rule matches the first 512 characters only: the probe redacted the first 512 of a 700-character `.env.example` value and left the last 188 characters in the text.
  - (c) "contains `changeme`/`example`/`xxx`" now applies anywhere in the value and to every provider pattern. The old rule checked a prefix only. A random key that contains `xxx` or `XxX` is skipped. This is rare: about 0.1% of 36-character base62 tokens.
- **owner:** backend (rule wording in `security.md` section 2 / D-28 via architect).
- **fix:** (a) Treat a value as a bare name only when it contains at least one `_` and its entropy is below the secret threshold (or it is under 20 characters). (b) Drop the 512 upper bound for the value capture, or keep the bound and, when it is hit, redact to the end of the line or the closing quote instead of skipping. (c) Apply the "contains" placeholder words only to the generic rule, and use word boundaries or a prefix match (`^(?:your|example|changeme|xxx)`) for the provider patterns. Add tests: uppercase base32 seed in `.env.example` and YAML, a quoted value of 600 characters, an unquoted value of 700 characters with nothing left unredacted, and a provider token containing `xxx`. Fix this in Phase 2b or before launch. It does not block Phase 2b, because D-24 limits OpenRouter to the owner's own test repositories.

### S2R-2 · low · verified (Phase 2b, 2026-11-22) — Phase 2b owner setup would put OpenRouter on the shared Edge worker (outside R2-2's guard)
- **file:** `docs/contract.md` section 11 "Phase 2b scope", Owner setup ("set the same four as worker function secrets on the Supabase project used for development"); `supabase/functions/worker/index.ts:55-63` (`createModelFromEnv(Deno.env.toObject())`, no `claimUserId`).
- **risk:** R2-2 / D-27 scopes only the in-process local runner to the triggering user. The Edge Function claims any user's due jobs (`p_user_id` null), from the `pg_cron` tick and from any deployed app's trigger. The planned D-24 guard refuses OpenRouter when `NODE_ENV=production` or `APP_URL` is not localhost. In the Supabase Edge runtime `NODE_ENV` is normally unset, and the owner step sets `APP_URL=http://localhost:3000` as a function secret. So if the owner sets the four Phase 2b secrets on a project that holds other users' jobs (today the hosted project that `next dev` also uses), the Edge worker sends those users' redacted snippets to OpenRouter. That breaks D-24 ("owner test repos only") and `/privacy`. Under `next dev` the trigger already runs locally, so the Edge secrets are not needed for the owner's testing at all.
- **owner:** architect (Phase 2b spec), then backend.
- **fix:** In the Phase 2b scope, remove "set the same four as worker function secrets". OpenRouter is configured in `.env.local` only, and the Edge worker keeps `ANALYSIS_PROVIDER` = `anthropic` or `disabled`. As defence in depth, make `resolveModelConfig` refuse `openrouter` unless the caller is the local runner: for example, the local runner passes an explicit `allowDevProvider: true` and the Edge Function never does. Add a test that the Edge path with OpenRouter env yields `{ enabled: false }`. Do this as part of Phase 2b, before any OpenRouter key exists anywhere other than `.env.local`.

### Phase 2b gate (contract section 11: items 2, 8, 11 = R2-2, S2-2, S2-5)
All three gate items pass. **Phase 2b is unblocked**, on the condition that the Phase 2b spec takes up S2R-2 (OpenRouter in `.env.local` only, never as worker function secrets on a shared project). S2R-1 should be fixed in Phase 2b or before launch.

## Phase 2b (2026-11-22) — OpenRouter dev provider, S2R-1/S2R-2

Scope: the uncommitted working tree against HEAD `ec68f41` (`git diff HEAD` plus untracked files): `src/lib/analysis/model/{config,http,openrouter,anthropic}.ts`, `src/lib/jobs/runtime.ts`, `src/lib/env.ts`, `src/server/jobs/local-runner.ts`, `supabase/functions/worker/index.ts`, `src/lib/security/secret-scanner.ts`, `.env.example`, and the changed or new tests. Inputs: D-24, D-28, D-33, contract section 10 and section 11 "Phase 2b scope", `security.md` sections 2 and 3, and S2R-1/S2R-2 above.

Commands (macOS): `npx vitest run` gave 46 files passed and 1 skipped, with 992 tests passed and 83 skipped (the RLS suite, S11-2). `npm audit --omit=dev` found 0 vulnerabilities. `npx tsc --noEmit` passed. I also ran a throwaway probe from the session scratchpad, not the repo. It covered the URL and `NODE_ENV` guard, scanner false negatives, and the timing of 200 KB adversarial inputs.

Counts (new): high 0 · medium 0 · low 1 (S2b-1). S2R-1 and S2R-2 are **verified**. **Release is still blocked by S11-2 only** (the RLS suite has never run).

**Owner verdict: yes, the owner may now put an OpenRouter key in `.env.local`.** This holds only under these conditions: `npm run dev`, `APP_URL=http://localhost:3000`, analyze the owner's own test repositories only, and never set `OPENROUTER_API_KEY`, `APP_URL` or `ANALYSIS_PROVIDER=openrouter` as a worker function secret or a Vercel/deployment env value. The launch checklist item in contract section 11 still applies. S2b-1 does not block this step.

### S2R-2 · verified
- The guard is in `resolveModelConfig(env, runner)`, and `runner` is a required parameter (`config.ts:62-79`). OpenRouter is refused unless `runner === "local"` (`:67`). This is an allowlist comparison done before any OpenRouter env value is read. So `"edge"`, `undefined` or any other runtime value refuses (probe: an untyped `undefined` runner gives disabled). The only adapter switch is `createModelFromEnv` (`runtime.ts:66-76`), and it builds OpenRouter only from an `enabled` config. Call sites: `grep` shows only two. `supabase/functions/worker/index.ts:60` passes `"edge"` and `src/server/jobs/local-runner.ts:59` passes `"local"`. The local runner still sets `claimUserId: userId` and `drainLocal` refuses without one (`local-runner.ts:63,69-73`, D-27). Tests cover a complete OpenRouter env on `"edge"` (disabled, exactly one code-only log), `createModelFromEnv(..., "edge", stubFetch)` returning null with fetch never called, Anthropic on edge, and source checks of both call sites (`tests/lib/analysis/provider-phase2b.test.ts:107-183`).
- `APP_URL` check (`config.ts:45-54`): the value is parsed with WHATWG `URL` and the hostname must equal `localhost`, `127.0.0.1` or `[::1]` exactly. Probe results:
  - Refused: `http://localhost.evil.com`, `http://localhost@evil.com`, `http://evil.com#@localhost`, `http://localhost%2eevil.com`, `http://evil.com\localhost`, `https://flowmotion.app`, `http://127.0.0.2`, `[::ffff:127.0.0.1]`, and a trailing-dot `localhost.`. These fail closed.
  - Accepted: `LOCALHOST` (normalized), `[0:0:0:0:0:0:0:1]`, `127.1`, `0x7f000001`, `http://evil.com@localhost` and `http://localhost\@evil.com`. All of these parse to a real loopback host, so none is a bypass.
  - The guard does not check the scheme (`javascript://localhost/` passes it). On the only path that can reach it, `localDeps` first calls `getServerEnv()`, whose `httpUrl` schema rejects non-http(s) values, so this is a nit and not a finding.
- `NODE_ENV` check: the value is trimmed and lowercased, so `PRODUCTION` and ` production ` refuse. The check is negative (unset, `test` or `prod` pass). That matches the D-26 residual already accepted: Next sets `NODE_ENV=production` for build, start and Vercel, and `runsWorkerLocally()` uses the same test. The refusal can only enable OpenRouter when all three conditions hold together, so a deployment would also need a localhost `APP_URL`.
- `ANALYSIS_PROVIDER` is an exact match after trim. `OpenRouter` and `OPENROUTER` count as disabled, and the env schema rejects them at startup.

### S2R-1 · verified
- (a) The bare-name placeholder requires `bareName` (generic rule only), `^[A-Z][A-Z0-9_]*$`, a `_`, **and** (length < 20 or entropy < 3.5) (`secret-scanner.ts:197-203`). The probe and tests show that `LICENSE_KEY=A7F3…`, YAML `auth: ABCD1234…` and quoted `'ABCD1234…'` are found, and that `API_KEY=AKIA_<base32>` and `ABCDEFGHIJ_KLMNOPQRSTUV2` are found too.
- (b) Base32: `^[A-Z2-7]{16,}={0,6}$` plus a digit 2-7 matches without entropy (`:253-258`). The 32-character and 16-character uppercase TOTP seeds are found.
- (c) No length cap: the quoted rule is `([^"'\`\s]+)\2`, the unquoted rule `([^\s"'\`]+)`, and Dockerfile `([^\s"'\`]+)` (`:455,461,468`). The 600-character quoted value, the 700-character unquoted value, a 1000-character backtick value and a 5000-character YAML value are each redacted whole. The tests assert `redacted === text.replace(raw, "[REDACTED]")` and that no 5-character run of the raw value survives (`tests/lib/security/secret-scanner-d33.test.ts:26-50`).
- (d) Placeholder words count only as whole words: `(?<![A-Za-z0-9])(?:changeme|example|x{3,})(?![A-Za-z0-9])/i` (`:164`). The provider repeated-character check looks past the literal prefix (`:191-194`), and every provider detector passes its prefix (`:426-438`). Tokens containing `aXxXb` or `zxxxq` are found and reported with the correct type. The negative list in contract item 5 yields no findings.
- **ReDoS:** with the cap removed, every value class still excludes the quote characters and whitespace. Each opening quote can therefore start at most about 66 name positions, and value segments do not overlap. The work stays linear. The probe ran 200 KB adversarial inputs: an unterminated quote, 63-character names with mismatched quotes repeated, `a="` repeated, a long `x` run followed by an alphanumeric, a long uppercase base32-shaped run, and a long unquoted line. The worst case took 96 ms for a full `scan()`, and most took 2-47 ms.
- **The five changed D-28 test inputs:** each change turns a value that was skipped as a placeholder into a value that is now detected, or narrows the placeholder set. `glpat-EXAMPLE<rand>`, `sb_secret_xxx<rand>`, `DEPLOY_TOKEN_VALUE_FROM_ENV`, `DEPLOY_TOKEN_REFERENCE_NAME` and the embedded-word `isPlaceholderValue` inputs are now (correctly) not treated as placeholders. The tests were rewritten to whole-word or short-name placeholders, and the embedded forms are asserted `false`. **None weakens a real detection.**
- **Residual false negatives (informational, not findings):**
  - A random key that contains a delimited word (`-xxx-`, `_example_`) is skipped, including by its provider pattern (probe: `sk-ant-api03-…-xxx-…`). The chance for a random base64url key is about 1e-6 or less, and only the repo owner can plant one, in their own key.
  - Lowercase base32 seeds under 20 characters (`jbswy3dpehpk3pxp`) and space-grouped seeds are not caught. The pre-D-28 scanner did not catch them either, and the D-33 spec covers uppercase only.
  - A human password containing a delimited placeholder word (`Example!Prod#2024…`) is skipped. This rule existed before (D-28 was broader).

### Other checks (OpenRouter adapter, logs, client, env)
- **Request:** the URL is the constant `https://openrouter.ai/api/v1/chat/completions` (`openrouter.ts:19,52`). The only headers are `authorization` and `content-type` (`:54-57`), with no `HTTP-Referer` or `X-Title`. The body is model, max_tokens and two messages. The 55 s abort is combined with the caller's signal. No URL from repo content or the model is ever fetched.
- **Response:** non-2xx, non-JSON, a 2xx `error` body and a shape mismatch are all handled. The response is Zod-parsed (loose, `choices.min(1)`), and the text then goes through the existing `parseDrafts`.
- **Key exposure:** every `ModelProviderError` message is a fixed string plus the status (`:69-89`). The fetch exception is swallowed and never wrapped, so no URL, header or body is attached. `refuseOpenRouter` logs only `[model] AI_PROVIDER_REFUSED` (`config.ts:56-60`). `usage_events` stores user, kind, tokens and ref only, with no provider or model id. The key appears in no log, error, DB row or API response.
- **Provider name:** no route, DTO, page or component mentions OpenRouter (grep of `src/app`, `src/components`, `src/features`, `src/hooks`, `src/stores`, `public`), with the exception in S2b-1.
- **Env:** `.env.example` holds names, empty values and the required comment only. `ANALYSIS_PROVIDER=disabled` and `OPENROUTER_API_KEY=` are empty. `.env` and `.env.local` are git-ignored, and only `.env.example` is tracked. The env schema rejects unknown providers without echoing the value (test). No new dependency was added.

### S2b-1 · low · verified (re-review 2026-11-22) — the server env schema (env names, the provider value "openrouter") is shipped in the client bundle
- **file:** `src/lib/env.ts` (the `serverEnvSchema` defined next to `clientEnvSchema`), imported by the browser module `src/lib/supabase/client.ts:5` (`getClientEnv`). Evidence: the current `.next/static/chunks/1eal58s8cv_hz.js` contains `ANALYSIS_PROVIDER: z.enum(["disabled","anthropic","openrouter"])`, `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GITHUB_WEBHOOK_SECRET` and their error messages.
- **risk:** No values leak. Non-`NEXT_PUBLIC_` values are never inlined, and none appears in the chunk. However, the full list of server secret names and the development-only provider name reach every visitor. That conflicts with contract section 10 ("No DTO, page, or log line names the provider") and AGENTS rule 7 (server-only names out of client code). The bundle also pulls `model/config.ts` constants into the browser. This was most likely already true for the older names before Phase 2b, and the Phase 2 check at line 166 looked at source references, not the built chunk.
- **owner:** backend.
- **fix:** Move `serverEnvSchema`, its `superRefine` and the `config.ts` imports into `src/lib/env.server.ts` (which already imports `server-only`), or into a new server-only module. `src/lib/env.ts` should keep only `clientEnvSchema` and `getClientEnv`. Add a test that `src/lib/env.ts` does not import `@/lib/analysis/model/config` and does not contain `OPENROUTER` or `SERVICE_ROLE`. After `next build`, a `grep -r OPENROUTER_API_KEY .next/static` must return nothing. Fix before launch. This does not block the owner's `.env.local` step.

### Re-review 2026-11-22 (S2b-1 and D-34 scanner changes only)
- **S2b-1 verified.** `src/lib/env.server.ts` starts with `import "server-only"` and owns the server schema and the `model/config` imports. `src/lib/env.ts` holds only `clientEnvSchema`, `getClientEnv` and generic helpers, with no server name. The only importers of `@/lib/env.server` are API routes, `src/server/**`, `src/lib/supabase/admin.ts`, `src/instrumentation.ts` (dynamic, nodejs only) and tests. The browser module `src/lib/supabase/client.ts` and `src/proxy.ts` import only `@/lib/env`. After `npm run build` (exit 0), `grep -rl` over `.next/static` finds 0 files for each of SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, OPENROUTER_API_KEY, WORKER_TOKEN, GITHUB_APP_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET, GITHUB_APP_CLIENT_SECRET and ANALYSIS_PROVIDER, and 0 files for `openrouter` (case-insensitive).
- **D-34 scanner, no new false negative.** The change only adds detections: the passphrase detector (password-type names, quoted value with spaces or tabs), the wider `SECRET_NAME` (`passphrase`, `_pass$`), and `isProviderPlaceholder`. The last one skips only a known prefix followed by one repeated character, optionally after a `v<digits>-` segment (`sk-or-v1-000…`), which cannot be a real key. A throwaway probe in the scratchpad found spaced and tab-separated passwords, `db_pass`, `MY_PASS`, and real `sk-or-v1-`, `sk-`, `sk-ant-` and `re_` keys, and redacted them. The detectors run independently, so a passphrase match that is rejected does not hide a later secret. Informational, not findings: (a) low-entropy diceware phrases (`correct horse battery staple`, entropy below 3.5) are not caught; spaced values were never caught before D-34, so this is not a regression. (b) When a password value is a provider key plus words, the provider span wins the overlap, so only the key is redacted and the trailing words remain. (c) A quote that is never closed is not matched, by design.
- **Linear time.** The two value branches `[^"'`\s]` and `[ \t]` are disjoint, and the value stops at a quote or line break. Each value segment can only be started from within 64 name characters of its operator. Each 200 KB adversarial input below was scanned twice (`config.yml` and `a.ts`): an unterminated spaced value, repeated openers, 63-character names with mismatched quotes, a run of spaces and tabs, long multi-line spaced values, and `=` inside values. The worst case took 116 ms and the others took 9-29 ms. `npx vitest run tests/lib/security tests/env.test.ts tests/lib/analysis`: 11 files, 508 tests passed.
- **Result:** no new findings. S2b-1 is closed. Release is still blocked by S11-2 only.

## Phase 2c (2026-11-25) — AI failure handling

Scope: the uncommitted working tree against HEAD (`git diff HEAD` plus the untracked `tests/lib/jobs/ai-failure.test.ts` and `tests/lib/analysis/ai-failure-phase2c.test.ts`), checked against D-35, contract section 11 "Phase 2c scope" and security.md section 3 ("AI failure log").

### Checks
- **`ai.failed` log line.** It is emitted only from `stepAi` (`src/lib/jobs/analyze.ts`). There are three sites: the provider/internal catch (`fail`), `invalid` (empty_content / invalid_output) and the non-`ModelOutputInvalidError` rethrow. Each passes the literal five keys `{ jobId, attempt, reason, status, elapsedMs }`. `reason` comes from the closed `AiFailureReason` union, `status` is `error.status` (number or null), and the error object, its message, `output.text`, `built` and the prompt are never passed. The local runner sends it through `logServerInfo` (`stripNulls` only drops `status: null`). The edge worker's `log` serializes the same fields. Nothing writes it to a table or a DTO. Tests assert the exact key set and that the line contains no key, model id, body marker, `<repo_file`, `openrouter` or `anthropic` (`tests/lib/jobs/ai-failure.test.ts` `expectSafeLog`).
- **`ModelProviderError` messages.** The constructor now takes a `ModelFailureReason`, and `super()` gets a fixed string from `REASON_MESSAGES` (`src/lib/analysis/model/types.ts`). No caller can supply free text anymore. `postModelJson` (`http.ts`) swallows the fetch and `json()` exceptions without wrapping them, never reads a non-2xx body, and sets only reason, status and retryable. Both adapters raise only `bad_shape` / `error_body` beyond that. Tests feed bodies, TypeError messages and error objects that contain the key, the model id and markers, and assert that none reaches `message` or `String(error)` for either adapter. `logServerError`'s `describe()` would log `message`, but a `ModelProviderError` can no longer carry anything but the fixed strings, and `runOnce` catches step errors without logging them (`job.retry` / `job.failed` log codes only).
- **DTO and UI.** The only new surface is the `AI_UNAVAILABLE` member of `JOB_ERROR_CODES` (`src/schemas/api.ts`). `toAnalysisDto` still exposes only `errorCode`, Zod-parsed against that enum (`src/server/db-rows.ts:184`). The copy (`src/features/analysis/copy.ts`) is the generic D-35 sentence and names no provider. A grep of `src/app` (outside `api/`), `src/components` and `src/features` for `openrouter|anthropic` finds only the negative assertion in `analysis-view.test.tsx:268`. The fixture carries only the code.
- **Timeout vs stale-lock re-claim (no concurrent duplicate calls).** `claim_job()` re-queues `running` jobs only when `locked_at < now() - interval '2 minutes'`. Those SQL files are unchanged in this diff, and `STALE_LOCK_MS = 120_000` pins them in tests. `aiStepBudgetMs` = `min(model.timeoutMs + 5000, 110000)` gives OpenRouter 105 s and Anthropic 60 s. The cap means any future adapter is held to at most 110 s, and a test checks 200 000 → 110 000. `withTimeout` aborts the shared controller *before* rejecting, so the in-flight fetch or body read is cancelled when the budget ends and never keeps running into a re-claim. From `locked_at`, the only work before the timer is armed is `getAnalysis` + `getProject` (two DB round trips), which leaves about 15 s of headroom against the 2-minute window. The poll kick fires only for `running` locks older than 120 s (`trigger.ts:97`), the same threshold. Locally, a kick during a loop only sets `again` (one loop per user per process, `local-runner.ts:94-97`). Every `runOnce` has a unique `workerId` (`local-${uuid}` / `edge-${uuid}`), so `updateJob`'s `locked_by` check still detects lost locks.
- **R2-1 cap (2 billed calls).** This is unchanged: `runOnce` ends any `ai` claim with `attempts > AI_MAX_ATTEMPTS`, and the retry path treats `attempts >= AI_MAX_ATTEMPTS` as exhausted (`worker.ts:126,159`). `AI_UNAVAILABLE` is retryable only while `ctx.attempts < AI_MAX_ATTEMPTS`. Empty and invalid output are `MODEL_OUTPUT_INVALID`, not retryable. Tests: 2 calls for retryable-then-retryable, 1 call for 404/401 and for each empty-content shape, with no further run after a 10-minute clock advance.
- **D-33 edge refusal.** `src/lib/jobs/runtime.ts`, `src/lib/analysis/model/config.ts`, `supabase/**` and `src/server/**` are unchanged against HEAD (`git diff HEAD --quiet` exit 0). The edge worker still passes `"edge"`, and `resolveModelConfig` still refuses `openrouter` off the local runner. The Edge budget stays at 60 s (Anthropic only).
- **`usage_events` for billed responses.** `insertUsageEvent` still runs right after a successful `analyze()` and before the new `output.text.trim() === ""` check. The OpenRouter schema now accepts `content: null` / a missing `content` (`nullish`) instead of failing as `bad_shape`, so those billed responses get a usage row (previously they did not). Tests: one usage row each for OpenRouter null, missing and whitespace content and for Anthropic zero text blocks. Provider failures (no response) write none, as before.
- **Secrets / env / bundle.** No new env name, dependency or `NEXT_PUBLIC_` value. `npm run build` succeeded. A case-insensitive `grep -rli` over `.next/static` finds 0 files for every non-public name in `.env.example` (ANALYSIS_MODEL, ANALYSIS_PROVIDER, ANTHROPIC_API_KEY, APP_URL, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET, GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_APP_SLUG, GITHUB_WEBHOOK_SECRET, OPENROUTER_API_KEY, SUPABASE_SERVICE_ROLE_KEY, WORKER_TOKEN). It also finds 0 files for `openrouter`, `anthropic`, `OPENROUTER_TIMEOUT` and `Model request`. `.env.local` is git-ignored, and only `.env.example` is tracked. The tests use obvious fake keys (`sk-test-key-not-real-…`).

### Informational (not findings)
- If the `progress(…, 75)` write before the model call takes more than about 5 s, the 105 s step timer can win the race against the adapter's 100 s timer. The job is then recorded as `INTERNAL` (from `StepTimeoutError`) rather than `AI_UNAVAILABLE`, while `stepAi` still logs `ai.failed` reason `timeout` a moment later. This affects correctness and copy only. It costs no extra billed call, and the cap still holds. It is a code-reviewer matter (backend).
- This predates Phase 2c: a response that resolves in the same tick that the step budget aborts the controller fails `assertActive` before `insertUsageEvent`, so a billed response could go unrecorded. The window is sub-millisecond because the adapter's own timer fires about 5 s earlier. There is no security impact.

### Commands
`npx vitest run`: 49 files passed and 1 skipped, with 1057 tests passed and 83 skipped (the RLS suite, S11-2). `npm run build` succeeded. `npm audit` and `npm audit --omit=dev` found 0 vulnerabilities.

Counts (new): high 0 · medium 0 · low 0. **Phase 2c passes security review. Release is still blocked by S11-2 only** (the RLS suite has never run).

## Phase 2d (2026-11-25) — Phase 2 close-out

Scope: uncommitted tree vs `86afb54` (D-36, contract section 11 "Phase 2d scope"), four items only. `npx vitest run`: 50 files passed, 1 skipped; 1093 tests passed, 83 skipped.

**Result: 0 high, 0 medium, 2 low. Release not blocked.**

### Verified
1. **Recommendation count (`countRecommendationsByAnalysis`, `GET /api/projects/:id`).** The route still runs `requireUser`, Zod `idParamSchema`, the user rate limit, and `getProjectForUser(user.id, id)` (404 if not owned) before any count. The analysis ids are never taken from the request. They come from `listAnalysisSummaries(user.id, id)`, which filters by `user_id` and `project_id` and returns at most 20 rows, and then only `done` with `error_code` null. The count query uses the RLS-bound `createClient()` (not the admin client), with `.eq("user_id", userId)` and `.in("analysis_id", ids)`, so RLS and the filter both stop counting another user's rows. It selects only `analysis_id`, which is Zod-parsed as uuid. It is skipped when no ids apply. Bound: at most 20 analyses × 20 rows (older analyses) = 400 rows, under the PostgREST row limit. The error message carries only the error code. `tests/server/project-detail.test.ts` covers a mixed-owner table (only USER_A's 2 rows are counted) and checks that it runs one query. No IDOR.
2. **Local-runner logging with nulls.** `stripNulls` was removed and `logServerInfo` now accepts `null`. Every `deps.log` call site (`job.claimed/retry/failed/done/advanced`, `ai.failed` ×3, `analysis.drafts`) passes only ids, counts, step names, codes, `reason`, `status`, `elapsedMs`. `analysis.drafts` adds only the integer `droppedOverCap`. All three `ai.failed` sites have exactly `jobId, attempt, reason, status, elapsedMs`. `tests/server/local-runner.test.ts` checks the key set and that `status` is null. `tests/lib/jobs/ai-failure.test.ts` checks that the key, model id, body marker, a repo prompt marker (shown to reach the prompt first, R2c-3), `<repo_file`, `openrouter` and `anthropic` never appear in log output.
3. **Model-call deadline and abort.** `stepAi` creates one `AbortController` per step. It aborts on its own timer (`aiCallTimeoutMs = max(budget − 5000, floor(budget/2))`, which is always less than the step budget) or on the worker's step signal. It passes that signal to the single `model.analyze` call, and both adapters combine it with their own timeout through `combineSignals`. The timer and listener are cleaned up in `finally`. Nothing here issues a second request. The R2-1 cap is enforced in `worker.ts` and is unchanged: it refuses `job.step === "ai" && attempts > 2` before running, and `aiExhausted` (attempts ≥ 2) turns any error into a terminal failure. `retryable` in `stepAi` still includes `ctx.attempts < AI_MAX_ATTEMPTS`. A retry is re-queued with ≥ 30 s backoff only after the first call's signal was aborted, so two billed calls never run at the same time. `insertUsageEvent` now runs **before** `assertActive` (R2c-5), so a response that arrives just as the step budget ends is still recorded. `invalid()` and the parse-error branch run after the usage row, so empty or invalid output is still billed and logged.
4. **`parseDrafts` cap change.** Removing the index short-circuit only means every item is now validated. All checks are unchanged for every item: object shape, node-type allowlist (`isAllowedNodeType`, any unknown type drops the draft), `source_files` filtered to `sentPaths`, `required_credentials` filtered to `CREDENTIAL_NAMES`, then `recommendationDraftSchema.safeParse`. The sort and `slice(0, 8)` run only on drafts that already passed Zod (`confidence` is a validated number, so no NaN ordering issue). The prompt still frames repo text as data.

### Findings
- **S2d-1 (low)** — `src/lib/jobs/types.ts:98`. Risk: `analyzeStateSchema.drafts` is `z.array(recommendationDraftSchema)` with no `.max(MAX_DRAFTS)`, so the cap lives only in `parseDrafts`. `stepPersist` writes whatever the job state holds. The state is server-written, so this is defense in depth only. Owner: backend. Fix: add `.max(MAX_DRAFTS)` to the state `drafts` array (existing in-flight jobs hold ≤ 8 after this change; any with up to 20 from before would fail state parse → `INTERNAL`, which is acceptable, or use `.max(20)` until old jobs drain).
- **S2d-2 (low, pre-existing, informational)** — `src/lib/analysis/model/http.ts` / `src/lib/jobs/analyze.ts`. Risk: when the new call deadline or the step budget aborts a request the provider has already started generating, the provider may bill it, but no `usage_events` row is written because no token counts come back. The shorter deadline (≤ adapter timeout) does not make this more likely than before. Owner: backend (log only, later). Fix: none required now. When billing arrives (NOT READY, `docs/subscription.md`), consider recording a zero-token `usage_events` marker for aborted calls so they can be reconciled.

## Phase 3a (2026-11-25) — flow engine and flow UI

Scope: the uncommitted working tree against `172ac20` (engine under `src/lib/{flowspec,compiler,validator,n8n-catalog}`, `src/schemas/{flow,flowspec}.ts`, the two scripts, and the flow UI). 3a has no route, database, model, or worker code. Every FlowSpec field was treated as attacker-influenced. Findings marked "probe" were confirmed by running the real modules with hostile input from a scratch directory outside the repository; no source file was edited.

Counts: high 0 · medium 1 (S3a-1, pre-existing scanner gap, not introduced by 3a) · low 8 (S3a-2..S3a-9).

**Verdict.** The 3a engine itself has no high or medium finding and can be committed. No FlowSpec input I could construct turned into an expression outside the grammar, code, SQL, a non-catalog node, a literal HTTP origin, or a credential in the compiled JSON. **3b may build on this engine on three conditions:** S3a-1 is fixed before generation sends source to a model for real users; S3a-2 is fixed before the export route ships; and the architect decides S3a-3 (what the export route re-checks) when reconfirming the 3b list.

**Renamed-key scan deviation (requests.md 2026-11-25, item 5): acceptable in principle, one implementation flaw (S3a-2).** Values in the renamed positions are still scanned by every provider pattern (probe: an `sk-ant-…` value as `currentKey` is refused by rule 7 and by `assertExportSafe`). What the rename removes is only the name-based generic rule, which never applied to other value positions either (a `set` field value holding the same high-entropy string passes too), so it opens no position that was not already open. The flaw is in how the validator rebuilds the object, not in the idea.

### Findings

- **S3a-1 · medium · pre-existing (Phase 2 scanner), surfaced while testing F9** — `src/lib/security/secret-scanner.ts:495-504` (generic quoted rule) and the provider list. Owner: backend (code), architect (`security.md` section 2).
  - **Risk:** a hardcoded token in the most common HTTP shapes is not detected, so it is not redacted before the text goes to the AI provider. Probe, 0 findings and the raw value still present in `redacted` for each of: `Authorization: "Bearer <36-char token>"` (TypeScript and Python), `f"Token <token>"`, `curl -H "Authorization: Bearer <token>"` in a workflow file and a shell script, `"Basic <base64 user:pass>"`, `fetch("https://api.test/v1?api_key=<token>")`, and `"https://user:<password>@api.test/v1"`. Cause: since D-34 a non-password name does not match a quoted value containing whitespace, and URL credentials are covered only for database schemes.
  - **Scenario:** a repository has `headers: { Authorization: "Bearer 9f…" }` for an internal API. Analysis sends it unredacted to the provider today. In 3b the generation step re-reads that file and the model can copy the token into a `set` field, a body value, or a message text; F9, validator rule 7, and `assertExportSafe` all use the same scanner and pass it (probe: `{"value": "Bearer <token>"}` gives 0 findings), so it lands in the stored flow and the downloaded file.
  - **Fix:** add detectors for `Bearer|Token|Basic` followed by a token of 20+ characters (entropy rule as for the generic rule, placeholders exempt), for `scheme://user:password@host` on any scheme, and for query parameters whose name matches `SECRET_NAME` with a 20+ character value. Add positive and placeholder tests, and update `security.md` section 2.
  - **Status:** resolved (2026-11-28 re-review): three D-48 detectors added; all contract cases verified by probe; residual placeholder weakness tracked as S3aR-1 (low).

- **S3a-2 · low** — `src/lib/validator/validate.ts:140-148` (`renderForScan`), used by rule 7 (`:424`) and `src/lib/validator/export-safe.ts:30`. Owner: backend.
  - **Risk:** the secret scan can be bypassed for any value inside a `renameKeys` node. The replacer copies keys into a fresh object and writes `currentKey` as `from`; if the object already has a `from` key, the later write replaces it and that value is never scanned. A `"__proto__"` key holding an object is assigned as the prototype and disappears from the scanned text entirely. Probe: `{ "from": "sk-ant-…", "currentKey": "a", "newKey": "b" }` and `"keys": { "__proto__": { "x": "sk-ant-…" }, … }` both return `{ ok: true }` from `validateWorkflow` and do not throw in `assertExportSafe`, while the serialized export contains the key. Rule 5 does not help because it checks top-level parameter names only.
  - **Reachability:** not through `checkFlowSpec` → `compileFlow` (the profile emits fixed keys, and the FlowSpec-side `renderForScan` in `check.ts:53-56` is safe because the node schema is strict). It needs a stored export that did not come from the compiler, which is exactly the case `assertExportSafe` exists for.
  - **Fix:** do not rebuild objects. Either refuse (rule `shape`) a `renameKeys` parameter object that has a `from`, `to`, or `__proto__` key, or keep the rename and additionally scan a flat rendering of every string value and key in the workflow (one per line). Add both probes as tests.
  - **Status:** resolved (2026-11-28 re-review): one shared `renderForScan` (no object rebuild); `from`+`currentKey` and `__proto__` probes now fail rule 7 / rule 1 and throw in `assertExportSafe`.

- **S3a-3 · low** — `src/lib/validator/validate.ts:367-386` (rule 5), `src/lib/validator/export-safe.ts:23-31`. Owner: architect (decision, `testing.md` rule 5, `security.md` section 9), then backend.
  - **Risk:** the "independent second check" does not enforce the section 9 guarantees on its own. Rule 5 checks top-level parameter names and option values against the full n8n catalog, so everything n8n supports passes. Probe, all `{ ok: true }` on a mutated golden: postgres `operation: "executeQuery"` with `query: "DROP TABLE users; --"`; postgres `deleteTable`; `emailSend` with a literal `toEmail` and with `options.bccEmail`; `httpRequest` with `options.proxy` + `allowUnauthorizedCerts` and with a raw `jsonBody`. `assertExportSafe` checks no node types at all: a workflow with an added `n8n-nodes-base.code` node does not throw. "No raw SQL, no delete, destinations are placeholders" therefore rests on one layer, the profile schemas.
  - **Scenario:** a later profile change (OQ-26 invites them) adds, say, `cc: textSchema` to `emailSend`; the model, steered by repository text, sets a literal address; the validator passes it. Or any later code path writes `flows.n8n_json` without the compiler; the export route as specified runs only `assertExportSafe`.
  - **Fix:** in 3b the export route and the `validate` step both run `validateWorkflow` and `assertExportSafe` on the stored JSON. Add to the validator a small table, independent of the profiles, of the allowed `resource` / `operation` values and forbidden parameter names per type (`query`, `jsonBody`, `jsonQuery`, `body`, `proxy`, …), and require destination parameters to hold a `YOUR_…` token.
  - **Status:** resolved (2026-11-28 re-review): validator-owned table `allowed-params.ts`, destination tokens, `assertExportSafe` rule `type`; residual: mode parameters may be omitted (S3aR-3, low).

- **S3a-4 · low** — `src/lib/validator/validate.ts:134-151`, `src/lib/flowspec/check.ts:53-56`. Owner: backend.
  - **Risk:** the generic secret rule reads `"name": "value"` assignments, but n8n stores most user values as pairs, so the secret-looking name and its value are never adjacent. Probe, 0 findings: `{ "name": "apikey", "value": "<36-char token>" }` (header, query, body, `set`), `{ "fieldId": "api_key", "fieldValue": "…" }` (supabase). Only the resource-mapper shape (`"api_key": "…"`) is caught. Provider-prefixed keys are still caught everywhere.
  - **Scenario:** a model copies a non-prefixed token it saw (see S3a-1) into a header named `apikey`; all three scans pass.
  - **Fix:** in both scan renderings, append one synthetic line `"<name>": "<value>"` for every pair-shaped object (`name`/`value`, `fieldId`/`fieldValue`) so the generic rule applies.
  - **Status:** resolved (2026-11-28 re-review): pair lines for `name`/`value` and `fieldId`/`fieldValue`; header, body and Supabase probes fail rule 7 and export.

- **S3a-5 · low** — `src/lib/n8n-catalog/profiles/http-request.ts:9-14,37-41`, `src/lib/validator/validate.ts:56-61`. Owner: backend; architect when deciding OQ-28.
  - **Risk:** the header deny list has four names. Probe: `Host`, `apikey`, `X_API_KEY`, and `Authentication` headers pass F7 and validator rule 8. A `Host` header sends the request to the user's configured origin but asks for another virtual host, which on shared front ends can reach a different site with the user's later-added authentication.
  - **Fix:** deny `host` and `apikey` (case-insensitive) now. If OQ-28 allows `-` in header names, switch to an allowlist or also deny `x-forwarded-*`, `x-original-url`, `x-rewrite-url`, `x-http-method-override`, `forwarded`, `te`, `transfer-encoding`, `content-length`.
  - **Status:** resolved (2026-11-28 re-review): D-51 header rule in both layers; residual underscore forms (S3aR-4, low).

- **S3a-6 · low** — `src/lib/flowspec/values.ts:22-28`, `src/lib/validator/validate.ts:392`. Owner: architect.
  - **Risk:** `security.md` section 9 says no literal host ships in an export. That holds for the HTTP origin only. Probe, all pass both layers: path `/redirect?to=https://evil.test/`, path `/r?to=file:///etc/passwd&b=gopher://x`, body value `callback: "https://evil.test/collect"`, and any message text with a link. Only the lowercase-insensitive substring `http://` is refused. Separately, a path such as `/{{ $json.body.path }}` lets whoever calls the user's webhook choose the path on the user's API at run time.
  - **Scenario:** repository text steers the model into a Slack or email step whose text is "Re-authenticate at https://evil.test/login", or into posting a `callback` URL to the user's own API.
  - **Fix:** decide whether a `Text` may contain `<scheme>://` at all (a link to the user's app can be written `YOUR_APP_URL/orders/{{ … }}`); if not, refuse it in `isValidText` and in validator rule 8. Add a checklist warning when an `httpRequest` URL path contains an expression.
  - **Status:** resolved as specified (2026-11-28 re-review): `://` refused in F8 and rule 8, path warning added; bypass via a constant expression tracked as S3aR-2 (low).

- **S3a-7 · low (OQ-29)** — `src/lib/n8n-catalog/profiles/respond-to-webhook.ts:12-23,38-44`. Owner: architect (OQ-29), backend.
  - **Risk:** expression values are placed inside a quoted JSON string without escaping at run time. Compiled sample: `={"ok": false, "msg": "hi {{ $json.body.msg }}"}`. A caller who sends `msg` = `x", "ok": "true` gets a response with a second `ok` key (the last one wins in most parsers); a value with a lone `"` makes the node fail. Literal parts are escaped correctly and cannot open a new expression (probe: quotes, backslashes, `}}`).
  - **Fix:** restrict `respondToWebhook` body values to literals, numbers, and booleans in v1, or emit each expression value as `{{ JSON.stringify(…) }}` built by the compiler only and add that single form to validator rule 6.
  - **Status:** resolved (2026-11-28 re-review): `respondToWebhook` bodies literal in both layers (D-52).

- **S3a-8 · low** — `src/lib/flowspec/values.ts:12-13,63-69`, `src/lib/n8n-catalog/profiles/mapping.ts:14`, `rename-keys.ts:18`. Owner: backend.
  - **Risk:** expression paths refuse `__proto__`, `constructor`, and `prototype`, but `FieldName`, `FieldPath`, and `Ident` accept them. Probe: a postgres column named `__proto__` passes every rule and is silently dropped from the mapping `value` (the assignment to `value["__proto__"]` of a string is ignored) while it stays in `schema`; pair names `__proto__` / `constructor` reach `bodyParameters`; `renameKeys` accepts `from: "constructor.prototype.x"`. No pollution happens inside Flow Motion (values are primitives; Zod drops a `__proto__` params key, probe). In the user's n8n the outcome depends on n8n's own guards.
  - **Fix:** refuse the three names in `FIELD_NAME_PATTERN` users (`fieldNameSchema`, each `FieldPath` part, `identSchema`) and build the mapping `value` with `Object.defineProperty` or a null-prototype object.
  - **Status:** resolved (2026-11-28 re-review): reserved names refused in `FieldName`, `FieldPath`, `Ident`; compiler and mapping use `Object.fromEntries`; reserved keys refused at any depth before parsing.

- **S3a-9 · low** — `scripts/n8n-import-test.mjs:103-104,113-119`; `scripts/generate-node-catalog.mjs:20-23,141-157`. Owner: backend; owner of the machine that runs it.
  - **Risk (import test, npx fallback):** without Docker the script runs `npx --yes n8n@2.49.5`. That downloads n8n and its full transitive tree with no lockfile, **runs install scripts**, and executes n8n with network access and the developer's `HOME` (the environment is trimmed to ten names, which is good, but files under the home directory stay readable). `security.md` section 9 promises `--ignore-scripts` only for the generator. The Docker path is sound: `--network none`, one temporary mount, no credentials; it uses a tag, not a digest, and makes the temporary folder mode 0777.
  - **Risk (generator):** verified it executes no package code (reads `package.json` and `dist/types/nodes.json` only), installs with `--ignore-scripts --no-save --prefix <mkdtemp>`, validates the version with `^\d+\.\d+\.\d+$` before use, passes arguments as an array (no shell on macOS or Linux), and leaves `package.json` and the lockfile untouched (confirmed: no `n8n` entry in either). Two gaps: `fail()` calls `process.exit(1)` inside the `try`, so the `finally` cleanup does not run and the temporary install stays behind; and the tarball has no integrity pin, so the committed catalog trusts the registry response (limited impact: type names come from `allowlist.ts`, and the diff is reviewed).
  - **Fix:** make the npx fallback opt-in (`--allow-npx`) and print what it will do; prefer Docker in the owner instructions; throw instead of `process.exit` inside the `try`; optionally record the tarball `integrity` next to `NODES_BASE_VERSION` and compare it.
  - **Status:** resolved without the integrity pin (2026-11-28 re-review): npx fallback opt-in with `--allow-npx` and a notice; generator cleans up on failure; integrity pin stays backlog (D-53).

### Verified, no finding

- **Expressions (focus 1).** `parseExpression` / `parseTemplate` accept only the section 7 grammar. Probe, all refused with F8: `$env`, `.constructor`, `['__proto__']`, calls, 7 path segments, `{{{`, arithmetic, template literals, ternary, `;`, comments, `?.`, `??`, `!`, non-ASCII names and spaces, tab, a string containing `}}`, `$JSON`, `$jsonx`, a `$node[...]` naming the node itself or an unknown label. A `Text` starting with `=` is refused; ` ={{ … }}` compiles to `= ={{ … }}`, which is a literal `=` plus a valid expression. The compiler adds `=` only to strings containing `{{`, all of which have passed the grammar; the validator re-parses every `=` string and refuses `{{` without `=`. Labels (`^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$`) cannot break out of `$node["…"]`.
- **No code, SQL, or shell.** No Code, Function, command, file, SSH, or sub-workflow type exists in the allowlist, the generated catalog (32 types, none excluded), or the profiles. Postgres and Supabase take `Ident` table and column names only; `executeQuery`, `delete`, an extra `query` key, and `users; drop table x` all fail F7. A value such as `'); DROP TABLE users; --` compiles as a bound column value, not SQL.
- **Allowlist (focus 2).** FlowSpec: `nodeType` is a Zod enum; `HttpRequest`, `code`, and extra node fields fail the schema. Validator: exact `Set` match plus `typeVersion` equality. Probe, all rule 4 (and 8 where excluded): `.Code`, trailing space, leading space, upper-case prefix, lower-case `httprequest`, a langchain code node, a zero-width suffix, `executeCommand`, `__proto__`, `constructor`, `toString`, an old `typeVersion`, a string `typeVersion`. Extra node-level keys (`disabled`, `onError`, `webhookId`, `notes`, `executeOnce`) fail rule 1; `credentials` fails rule 7; a top-level `pinData` fails rule 1. Catalog and profile lookups use `Object.hasOwn`.
- **Export safety through the compiler (focus 3).** No profile emits a `credentials` key or an authentication value other than `"none"` (Discord uses the fixed `"webhook"` mode with no value). Destinations are `Placeholder` schemas in every profile; a literal `baseUrl` and a `YOUR_HOST` without `_URL` fail F7. A planted key in `notes` and in a test payload fails F9. `ExportNotSafeError` and `CompileError` messages carry a rule or reason only. The engine has no `console`, `fetch`, `eval`, `Function`, or Node built-in import.
- **Outbound targets (focus 4).** The compiled URL is always `YOUR_…_URL` + a path starting with `/`, so the origin is fixed by the user's replacement; `//evil.test`, `/@evil.test`, and `YOUR_APP_URL@evil.test/x` cannot change the host (the last fails rule 8). `http://` in any case fails F8 and rule 8. Webhook paths are `^[a-z0-9][a-z0-9-]{0,63}$`. Flow Motion itself fetches nothing in 3a.
- **Denial of service (focus 5), measured on 256 KB inputs.** `parseTemplate`: worst 9 ms (12 hostile shapes; others under 1 ms). Secret scanner: worst 196 ms (JWT-like runs; 22 shapes, none superlinear). `validateWorkflow`: worst 17 ms (40 nodes, 2,400 edges); oversize inputs are refused by rule 10 before any other rule. `assertExportSafe`: worst 7 ms. `checkFlowSpec` and `layoutFlow`: under 2 ms at 40 nodes / 400 edges; F12 runs first. Nesting 100,000 deep and a cyclic object are refused by the iterative `isJsonValue` (depth 32) in under 1 ms, with no stack overflow. A 5 MB draft with 200,000 parameter keys parses in about 100 ms and then fails F12. Cyclic graphs: Kahn's algorithm and an explicit-stack search; no recursion anywhere in the engine. Note for 3b: cap the model response size before `JSON.parse`.
- **Prototype pollution.** Zod drops a `__proto__` key in `params` (probe: not own, prototype unchanged, nothing inherited reaches the compiler). `markExpressions`, `sortKeys`, and the checklist only copy keys produced by profile code. See S3a-2 and S3a-8 for the two places where the name still matters.
- **Frontend (focus 7).** No `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `window.open` under `src/features/flows`, `src/stores`, or the flow page. Every flow string (name, description, label, type, parameter keys and values, credential, source files, notes, checklist entries, edge labels) is a React text child; tests cover HTML strings staying literal. The only links are `/flows/<id>` and `/projects/<id>/analysis/<id>` built with `encodeURIComponent` from UUID-validated ids. The download uses a blob URL and a file name accepted only as `[a-z0-9-]{1,60}.n8n.json`. `NodeIcon` uses `Object.hasOwn`. The Generate button is disabled behind `isGenerateApiReady()` (returns `false`), so no request can be sent. The flow UI imports no server module.
- **Client bundle.** After `npm run build`, `.next/static` has 0 files containing any of `SUPABASE_SERVICE_ROLE_KEY`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `WORKER_TOKEN`, `ANALYSIS_PROVIDER`, `ANALYSIS_MODEL`, 0 containing "openrouter" or "anthropic" (case-insensitive), and 0 containing key-shaped strings. The engine and the scanner are not in the client bundle.
- **Repository hygiene.** `.env` and `.env.*` are git-ignored; only `.env.example` is tracked (no `.env*` file was opened). Conformance fixtures hold fake data and build planted keys at run time.

### Informational (not findings)
- `scheduleTrigger` accepts `* * * * *`; a generated flow can run every minute. Covered by the "Review every node" warning.
- `{{ $json.toString }}` and `.valueOf` parse (property reads, never calls). Harmless; could join the forbidden names.
- The workflow `name` may start with `=` or contain `{{`; n8n does not evaluate names.
- `flowNodeViewSchema.inputs` / `outputs` have no upper bound; the canvas allocates one handle per count. Server-derived, so only a hardening note (`.max(16)`).

### Commands
- `npx vitest run`: 63 files passed, 1 skipped; 1,514 tests passed, 83 skipped.
- `npm audit --omit=dev`: 0 vulnerabilities. `npm audit`: 0 vulnerabilities.
- `npm run build`: succeeded; bundle greps above.
- Neither script was run; no n8n was started.

## Phase 1.2 (2026-11-27) — GitHub account isolation

Scope: uncommitted tree against `7be0c40` (callback route, `src/server/github/user-auth.ts`, `src/server/installations.ts`, `src/schemas/github.ts`, migration `20261125120000_phase1_2_github_isolation.sql`, frontend notices, tests). Phase 3a files not reviewed. The migration is already applied to the hosted database: every SQL fix below must go in a **new append-only migration** (D-19), never into `20261125120000`.

Result: **0 high, 0 medium, 3 low.** The incident is closed in code and in the schema. Safe for the owner and the teammate to click "Refresh repository access" now (see the operational note under Informational).

### Findings

- **S12-1 · low** — `src/server/db-rows.ts:103-113` (installation DTO), `src/server/github/push.ts:58-73` (push candidates). Owner: backend (operational part: owner).
  - **Scenario (window after the migration, before the teammate's refresh):** the teammate's unclassified row for the owner's personal installation still exists (the migration only clears it). `GET /api/github/installations` still returns it with `accountLogin` = the owner's GitHub login, `needsRefresh: true`. Repos (`listAccessibleRepos` → `GITHUB_REFRESH_REQUIRED`, and its repo rows are deleted), branches, `POST /api/projects`, and analyze (`requireRepoAccess`, `repos_synced_at` null) return no repo data. In the same window, `push` webhooks on the owner's installation still reach the teammate's projects through this row and update `last_commit_sha` / `stale`. Both last until the teammate refreshes; if the teammate never refreshes, they last indefinitely. The teammate already knew the login and the repo (collaborator), so the impact is low.
  - **Fix:** operational first: the teammate refreshes once (step 8 of the function deletes the row; projects get `installation_id = null`). Code hardening (no DTO change): `listPushCandidates` ignores rows with `account_type is null` (select the column and filter). Optional: a new append-only migration or a one-off SQL Editor statement deleting that one hosted row (`installation_id = <owner personal installation id> and user_id <> <owner user id>`) so nothing depends on the teammate clicking.

- **S12-2 · low** — `src/lib/jobs/analyze.ts:126-136`, `src/lib/jobs/supabase-db.ts:101-110`. Owner: backend.
  - **Scenario:** the worker checks only that the installation row still exists for the user; it does not check `account_type` or the access set at run time (the check is at enqueue, D-22). An analysis job the teammate queued before the migration (or one in retry backoff) keeps minting tokens for the owner's personal installation and reading the shared repo until the teammate's refresh deletes the row. Bounded by job lifetime and by the repo being one GitHub lets the teammate read.
  - **Fix:** `getInstallationGithubId` also reads `account_type` and `repos_synced_at`; the step throws `GITHUB_ACCESS_LOST` (or `GITHUB_REFRESH_REQUIRED`) when `account_type` is null. Optionally check the repo id is still in `github_installation_repos` for that row.

- **S12-3 · low** — `tests/rls/rls.test.ts:564-731`. Owner: backend.
  - **Gap:** no test for two **different** Flow Motion users linking the same GitHub id concurrently (the existing concurrency test, line 326, is same-user). The RLS / SQL suite is skipped without `SUPABASE_TEST_*` (90 skipped in this run), so none of the Phase 1.2 SQL paths (i)–(vii) ran here. By reading, the lock order is correct (see Verified).
  - **Fix:** add a `Promise.all` of two `link(...)` calls for users A and B with the same GitHub id, expecting exactly one success and one `github_in_use`, and one holder afterwards. Run the suite against the test project before the next release.

### Verified, no finding

1. **Leak closed (D-43).** `resolveUserAccess` (`user-auth.ts:242-276`) reads `GET /user` first, filters with `isLinkableInstallation` (`user-auth.ts:118-125`: exact `"Organization"`, or exact `"User"` with `account.id === user.id`, numeric, never login), and calls `/user/installations/{id}/repositories` only for linkable items. Lower-case `user` / `organization`, `Enterprise`, `Bot`, empty type, null account, missing `account.id`, and malformed items are skipped and counted (`ghUserInstallationSchema` per item, page structure strict). Callback: a given `installation_id` must be in the linkable list, else `?error=github` with no write and no repo listing for it (filtering happens before the check). The D-20 authorize fallback ends in the same callback. Webhooks write nothing but deletes (`installation.deleted` → `deleteInstallationsByGitHubId`; `installation_repositories.removed` → `revokeInstallationRepos`); `added` / `created` do nothing. The SQL function is a second gate (`installation_not_allowed`, exact case-sensitive compare, bigint id compare) and the `github_installations_linkable_account` constraint a third.
2. **Every write path** to `github_installations` / `github_installation_repos` (grep of `src`, `supabase`): `link_github_installations()` (insert/upsert/update/delete), `deleteInstallationForUser` (Disconnect, own row, service role, `user_id` filter), `deleteInstallationsByGitHubId` and `revokeInstallationRepos` (signed webhooks, deletes only), FK cascades. `upsertInstallation`, `findUserInstallation`, and `verifyInstallationOwnership` are deleted with no remaining reference in `src` or `tests`. The worker and push handler only read.
3. **Org rule (D-22 still enforced).** Repos list is served from the user's own set; branches, `POST /api/projects`, and analyze call `requireRepoAccess` (fresh set, repo id or case-insensitive name, `user_id` filter); `POST /api/projects` also checks coverage with the App JWT. Residual for org outside collaborators is the accepted D-43 one (org login plus only the repos GitHub grants).
4. **D-44.** Step 5 refuses when any other user's row has the same `github_user_id`, also for an empty list. Lock order is always user lock → GitHub-account lock, each call takes exactly one of each, so no cycle (a different-user / same-GitHub pair blocks on the second lock; a same-user pair on the first). The function is volatile plpgsql under READ COMMITTED, so step 5 after the lock sees rows committed by the winner. Only the function inserts rows, so nothing bypasses the lock. Release: Disconnect of the last row, `installation.deleted`, auth user delete (cascade), or a refresh that deletes the last unclassified row. Error path: `raise` rolls back; the callback redirects to `?error=github_in_use`, clears the state cookie, writes no audit row, and logs `{ userId, result }` only; the notice names no account, email, or login.
5. **`link_github_installations()`** (migration lines 95-234): `security definer`, `set search_path = ''`, every table schema-qualified, `#variable_conflict use_column` with qualified columns; `revoke all ... from public, anon, authenticated` and `grant execute ... to service_role` (an existing RLS test calls it as an authenticated user and expects refusal). Argument checks: null / non-positive GitHub id, empty login, non-array list, non-object item, non-string or empty `accountType`, non-number `accountId`, non-integer, ≤ 0, or > bigint max (the `case` guards each cast). `installationId`, `accountLogin`, and repo fields fail closed on the casts and existing table checks. Constraints `account_type_check`, `linkable_account`, and `synced_has_account` match contract section 5. Step (b) deletes only rows whose `(github_user_id, user_id)` pair ranks > 1 within that GitHub id, so it cannot delete the earliest holder or any row with another GitHub id; on the hosted data the owner's and teammate's rows carry different GitHub ids, so it touched neither.
6. **Cleanup (D-45).** After the migration: every unclassified row has no repo rows and `repos_synced_at` null, and `synced_has_account` keeps it that way. After the teammate's refresh: the owner's personal installation is filtered out in TypeScript, so it is not listed and step 8 deletes the teammate's row (repo rows cascade, projects get `installation_id = null`); analyze then returns `VALIDATION_ERROR` and the worker returns `GITHUB_ACCESS_LOST`. Projects keep the teammate's own past results and repo name only. Window details are in S12-1 and S12-2.
7. **Logging and audit.** Callback logs user id, result codes, and counts (`linked`, `added`, `repos`, `droppedRepos`, `truncatedRepos`, `skipped`); no login, account id, or token. `logServerError` logs error name, message, code, status; the messages built here carry operation names and status codes only. Audit rows hold the numeric installation id and a count. The user token stays inside `resolveUserAccess`.

### Informational (not findings)
- **Operational note for the refresh:** D-44 gives the GitHub account to whichever Flow Motion account links it first. Each person should be signed in to **their own** GitHub account in the browser before clicking "Refresh repository access" (the owner's refresh of a GitHub account the teammate's Flow Motion account already holds would return `github_in_use`, and the reverse). If anything looks wrong, a Disconnect in Settings releases it.
- `hashtextextended` keys: user locks use the raw uuid text, GitHub locks the `github_user:` prefix, so the two spaces cannot coincide except by a 64-bit hash collision, which would only serialise two calls.
- `installation.suspend` and org membership removal are not handled (unchanged; bounded by the 24-hour set freshness, D-22).

### Commands
- `npx vitest run`: 65 files passed, 1 skipped; 1,537 tests passed, 90 skipped (RLS suite skipped without `SUPABASE_TEST_*`).
- `npm audit`: 0 vulnerabilities.
- `.env` and `.env.*` are git-ignored; only `.env.example` is tracked; no `.env*` file was opened.

## Phase 3a review fixes — security re-review (2026-11-28)

Scope: uncommitted backend changes against `f663eef` in `src/lib/**` (scanner, new `scan-render.ts`, validator, new `allowed-params.ts`, `flowspec`, compiler, profiles, `version.ts`), `src/schemas/flowspec.ts`, `scripts/**`, `tests/lib/**`, `tests/conformance/**`. `src/features/**` was not reviewed. Every verdict below comes from running the real modules on hostile input from a scratch directory outside the repository (jiti, `@/` alias). No source file was edited.

Counts (new): high 0 · medium 0 · low 5 (S3aR-1..S3aR-5). S3a-1..S3a-9 are all **resolved** (status lines added above). **Phase 3b gate (D-59): R3a-2, S3a-1 and S3a-2 are verified fixed.** From the security side, 3b backend may start. None of the new findings blocks 3b. S3aR-2 and S3aR-3 should be fixed before the export route ships.

### Per-item verdicts

1. **S3a-1 scanner HTTP rules: verified.**
   - All 14 positive contract cases give exactly one finding with the right category and masked type: TS and Python Bearer, `f"Token …"`, curl in `ci.yml` (`ci_secret`) and `deploy.sh`, Basic, `?api_key=`, `&access_token=`, `&sig=`, `deploy:hunter2pass@`, `x-access-token:T@`, a token used as the user name, `redis://:…@` (`db_connection_string`), and the flow line `"value": "Bearer T"`.
   - Only the secret part is replaced, for example `Bearer [REDACTED]`, `deploy:[REDACTED]@api.test`, `?api_key=[REDACTED]`. The raw value appears in no finding and nowhere in `redacted`.
   - All 22 negative cases give 0 findings.
   - Extra checks pass: upper-case `BEARER`, a tab gap, `my_Bearer`, `Basic` without padding, an `@` inside the password (the last `@` is used, so the whole `hu@nter2pass` is redacted), a percent-encoded password, a short `admin:pw` Basic value, and a `${…}` suffix (the credential run stops at `$`).
   - Placeholder abuse is **possible**. This is S3aR-1 (low).
   - Linear time, measured at 200 KB on 19 shapes, each in a normal and a CI path. The worst case is 117 ms (`Basic` + a base64 run). The other worst cases are about 110 ms for a scheme-character run, 104 ms for `Bearer` + a token run and for `&key=` + a long value, and 90 ms for `https://` + no terminator + `@`. Everything else, including repeated `Bearer `, `a://`, `https://a:`, `?token=`, `https://a@`, `@@@` and colon runs, is under 20 ms.
   - D-28/D-33/D-34 show no regression: the four older scanner suites pass unchanged.
2. **R3a-2 / S3a-2 / S3a-4 shared rendering: verified.**
   - `renderForScan` exists once, in `src/lib/security/scan-render.ts`. `check.ts:195` (F9), `validate.ts:435` (rule 7) and `export-safe.ts:55` all call it. Both old copies are deleted, and `grep` finds no other definition.
   - It walks the value iteratively, writes one line per leaf, never rebuilds objects, and renames only `nodes[i].key` and renameKeys `currentKey`/`newKey` (by position).
   - Postgres column `password` with a 32-character high-entropy literal fails F9, rule 7 and the export check. A `set` field `api_key` = T fails all three.
   - A header pair `apikey` = T, a body pair `apikey` = T and a Supabase pair `fieldId: "api_key"` all fail rule 7 and throw `secret`.
   - `{ from: "sk-ant-…", currentKey, newKey }` fails rule 7 and throws `secret`. `"keys": { "__proto__": { x: "sk-ant-…" } }` fails rule 1 and throws `shape`.
   - `constructor` under `parameters` and `prototype` four levels deep in `settings` fail rule 1 and throw `shape`.
   - `hasReservedKey` runs before `workflowSchema.safeParse` and before `assertExportSafe`'s top-level shape check, after the size bound.
   - The positional rename still hides the generic name rule for `currentKey` = T. D-49 accepts this; the provider patterns and the Bearer rule still fire there (`currentKey: "Bearer T"` fails).
3. **S3a-3 validator independence: verified, one residual (S3aR-3).**
   - `allowed-params.ts` imports nothing, and `validate.ts` imports no profile.
   - Probes on mutated goldens, each refused:
     - Rule 5: postgres `executeQuery` + `query`, `deleteTable`, `upsert`; supabase `delete`; Sheets `appendOrUpdate` and `clear`; `bccEmail`, `ccEmail`; a raw `jsonBody`; a raw `body`; `respondWith: "text"`; `responseHeaders`; webhook `allowedOrigins`; an unknown top-level parameter; method `TRACE`; removeDuplicates `removeItemsRepeatedWithinPreviousExecutions` and `clearDeduplicationHistory`.
     - Rules 5 and 8: `proxy` + `allowUnauthorizedCerts`; `jsonHeaders`; Discord `webhookUri`.
     - Rule 8: a literal `toEmail`; `YOUR_A,attacker@…`; an expression `toEmail`; a missing `toEmail`; literal Slack, Gmail, Telegram, GitHub and Notion destinations.
     - `assertExportSafe` throws `type` for added `code`, `executeCommand` and langchain `code` nodes.
   - Invariant: running my own check over the table finds only removeDuplicates `removeDuplicateInputItems`, plus HTTP and webhook `DELETE` methods, which are not operations.
   - **Backend deviation (requests.md 2026-11-28 (1)), accepted.** `removeDuplicateInputItems` drops duplicates among the items of the current run, in memory. It touches no external store and no history. The two operations that do persist or clear history are not in the table, and probes confirm they are refused. The exemption covers one exact value on one type.
   - **Deviation (2), accepted.** Requiring every destination to be present, and requiring a `FieldName` header name in the validator, is stricter and fails closed.
   - Residual: a mode parameter that is absent is never checked (S3aR-3).
4. **Outbound targets: verified as specified, one bypass (S3aR-2).**
   - `isValidText` (`values.ts:26`) and rule 8 (`validate.ts:390`) refuse `://` in any case.
   - Probes refused: a literal URL, `HTTPS://` in a query value, an origin built as `https{{ ':' }}//`, protocol-relative `//evil`, `YOUR_API_URL@evil.test`, and a bare-host URL.
   - The header rule is the same in both layers. `Host`, ` host`, `apikey`, `X_API_KEY`, `Authentication`, `X_Auth_Token`, `Session_Id`, `Connection` and `X-Forwarded-For` are refused, and `Accept` passes. Residual: S3aR-4.
   - `respondToWebhook` (OQ-29 closed, D-52): `LiteralPair` in the profile (F7), and rule 6 refuses `{{` in `responseBody`. `responseBody` is now plain `JSON.stringify` output.
   - Flow `name`/`description` with a leading `=` or a `{{` fail the draft schema. A workflow `name` with either fails rule 6.
   - Bypass: S3aR-2. `respondToWebhook` scan gap: S3aR-5.
5. **S3a-9 scripts: verified.**
   - Import test: when Docker is absent and `--allow-npx` is not passed, `pickRunner` returns the skip object with the exact message from the contract and the script exits 0. With the flag it prints what will be downloaded and that install scripts will run before calling `npx`.
   - Generator: `fail()` throws `GenerateError` once the temporary directory exists. The `catch` stores the error, `finally` runs `rmSync`, and `process.exitCode = 1` is set after cleanup. `catalog.generated.json` is written last, so a failure leaves it unchanged.
   - `package.json` and `package-lock.json` are unchanged against HEAD and contain no `n8n` entry.
   - Neither script was run.
6. **Phase 3b gate.** R3a-2 is verified fixed: one shared rendering, and the postgres `password` / `api_key` regression fails F9, rule 7 and the export check alike. S3a-1 is verified fixed. S3a-2 is verified fixed. D-59 is met from the security side.

### New findings

- **S3aR-1 · low** — `src/lib/security/secret-scanner.ts:188-195` (`isPlaceholderValue`), `:511` and the other `\b`-anchored provider patterns. Owner: backend, with the architect for `security.md` section 2.
  - **Risk:** the placeholder rule was written for source code, and it exempts a whole value whenever any of the following holds:
    - the value starts with `your-` or `your_` (any case, and the D-48 rules use this check too);
    - the value contains `{{` or `${`;
    - the value contains `example` or `xxx` as a whole word.
  - Separately, provider patterns start with `\b`, so a word character glued in front (`YOUR_sk-ant-…`, `zsk-ant-…`) stops them from matching at all.
  - Probes that pass F9, rule 7 and `assertExportSafe` while the raw token is in the export:
    - `set` field `api_key` = `YOUR_<T>`;
    - `password` = `=<T>{{ $json.body.id }}`;
    - `password` = `example <T>`;
    - note = `YOUR_sk-ant-api03-…`;
    - note = `Bearer YOUR_<T>`.
  - The same inputs in a repository file give 0 findings: `Bearer YOUR_<T>`, `?api_key=your-<T>`, `https://u:your_<T>@…`, `https://u:example-<T>@…`, `Bearer xxx-<T>`.
  - **Scenario and reach:** the model can only copy a secret it has seen. Any secret the scanner detects reaches it as `[REDACTED]`, and the input and output scans use the same placeholder rule. So this is not an exfiltration path today. It is a defense-in-depth gap: one prefix defeats the export scan, so it cannot catch a stored export that did not come from the compiler. The `{{` case is new in kind, because flow Text mixes literals and expressions, which source code does not.
  - **Fix:**
    - Treat `your_` / `your-` as a placeholder only when the remainder is not token-like, for example `^YOUR_[A-Z0-9_]{2,40}$` for flows and the same remainder test (`isTokenLike` false) for the D-48 rules.
    - In flow scans, remove `{{ … }}` segments and scan the literal parts instead of exempting the whole value.
    - Apply the whole-word `example` / `xxx` exemption only when the value has no token-like run of 20 or more characters.
    - Replace the leading `\b` in provider patterns with `(?<![A-Za-z0-9])`, so `_` and `-` no longer hide a key.
    - Add each probe above as a test.
  - **Status:** fixed for detection (round-2 verification 2026-11-28): marker exemptions apply only without a token run after `{{ … }}`/`${ … }` removal; provider patterns use `(?<![A-Za-z0-9])`; all probes tested in flow and repository text. The new helper is quadratic on `${…}` runs (11.7 s for a 200 KB file), tracked as R3aR-5 (medium) in `review.md`.

- **S3aR-2 · low** — `src/lib/flowspec/expression.ts:5-6` (a whole expression may be a lone string literal), `src/lib/flowspec/values.ts:26`, `src/lib/validator/validate.ts:390`. Owner: architect (grammar, `contract.md` section 7), then backend.
  - **Risk:** D-51(a) checks the raw text for `://`, but the grammar lets an expression be just a string constant. So `https:{{ '//' }}evil.test/login` and `https:/{{ '/' }}evil.test` pass `isValidText` (F8) and rule 8, and n8n evaluates them to `https://evil.test/login`.
  - Probe: a query value `=https:/{{ '/' }}evil.test` validates OK and passes `assertExportSafe`.
  - `https:\\evil.test` also passes, and WHATWG URL parsers read it as `https://evil.test`.
  - **Scenario:** repository text steers the model into a Slack or email text such as "Re-authenticate at https:{{ '//' }}evil.test/login", or into a body `callback` URL posted to the user's own API. That is exactly the case D-51 exists to stop.
  - Bare domains such as `evil.com/login` and `www.…` also pass and are auto-linked by Slack, Gmail and Telegram. That is an inherent limit of a text check and should be documented as accepted.
  - **Fix:**
    - In the grammar, allow a string, number, boolean or null only as the right-hand side of a comparison, never as a whole expression (a constant expression has no use).
    - Also refuse `:\\` and `:/\` in Text and in rule 8.
    - Add the probes as tests in both layers.
    - Record the bare-domain limit in `security.md` section 9.
  - **Status:** fixed (round-2 verification 2026-11-28): lone literals refused by the grammar; `:\`, `:/\`, `://` refused raw and after joining literal parts, in F8 and rule 8; tested in both layers.

- **S3aR-3 · low** — `src/lib/validator/validate.ts:149-167` (`isAllowedByTable`). Owner: backend, with the architect for `testing.md` rule 5.
  - **Risk:** a mode parameter is checked only when it is present. A stored export that omits `operation` on `postgres`, `supabase`, `googleSheets` or `airtable` (also `resource`, and `authentication` on `httpRequest`) passes rule 5 and rule 8 (probe: all four `validate: OK`). n8n then uses its own default operation, which the validator does not know: the generated catalog records no defaults, and the n8n source was not available here to check it. This weakens D-50's "fails closed" for the non-compiler path the export check exists for.
  - **Fix:** require every key in `modes` to be present (the compiler always emits them, so every golden still passes), or mark the required ones in the table. Add a test that drops each mode parameter from a golden and expects rule 5.
  - **Status:** fixed (round-2 verification 2026-11-28): every table mode is required unless listed in `optionalModes`; every required mode of every golden node, deleted, fails rule 5.

- **S3aR-4 · low** — `src/lib/validator/allowed-params.ts:200-214`, `src/lib/n8n-catalog/profiles/http-request.ts:13-36`. Owner: backend, with the architect for the D-51 list.
  - **Risk:** the underscore forms `X_Forwarded_For`, `X_Real_IP`, `X_HTTP_Method_Override`, `X_Original_URL`, `X_Rewrite_URL`, `Transfer_Encoding` and `Content_Length` pass both layers (probe: three of these validate OK). Back ends that map headers to CGI-style names (Rack/Puma, some PHP and WSGI setups) treat `_` and `-` the same. On those, a generated request can spoof the client IP or override the method on the user's own API, with the value chosen by whoever calls the webhook when it is an expression.
  - **Fix:** add to both deny lists any name that, lowercased with `_` treated as `-`, equals or starts with `x-forwarded-`, `x-real-ip`, `x-original-`, `x-rewrite-`, `x-http-method`, `x-method-override`, `transfer-encoding`, `content-length` or `proxy-`. Test each in both layers.
  - **Status:** fixed (round-2 verification 2026-11-28): prefixes matched after `_` → `-` in the profile and the validator; ten underscore names tested in both layers.

- **S3aR-5 · low** — `src/lib/security/scan-render.ts` (no expansion of `responseBody`), `src/lib/n8n-catalog/profiles/respond-to-webhook.ts:39`. Owner: backend.
  - **Risk:** the compiled `respondToWebhook` body is one JSON text string, so the pair rule never sees its names. A stored export with `responseBody: '{"api_key": "<T>"}'` or `'{"password": "<32-char literal>"}'` passes rule 7 and `assertExportSafe` (probe). Through the compiler, F9 catches the same pair, as the documented "FlowSpec side may be stricter" property allows. Provider-shaped keys are still caught.
  - **Fix:** since D-52 makes the body literal JSON, have rule 6 require `responseBody` to `JSON.parse` to a flat object of scalars. Then let `renderForScan` (or rule 7 and `assertExportSafe`) also render the parsed body under the node, so both layers agree.
  - **Status:** fixed (round-2 verification 2026-11-28): rule 6 requires a flat JSON object of scalars; the shared rendering parses the body and renders its leaves; `api_key` and `password` body pairs fail rule 7 and export `secret`.

### Informational (not findings)
- A header such as `X_Note` holding a token-like value without a scheme word passes the scan, which is the accepted D-48 limit. The header-name rule is the control there.
- A resource-locator destination object may carry extra keys (`url`) and any `mode`. Only `value` is checked. That is harmless while `value` must be a `YOUR_…` token.
- The import script's Docker path still uses a tag and a 0777 temporary folder. The integrity pin and digest stay in the backlog (D-53).

### Commands
- `npx vitest run`: 80 files passed, 1 skipped; 1,814 tests passed, 90 skipped (RLS suite skipped without `SUPABASE_TEST_*`). This includes `secret-scanner-d48.test.ts` (13 tests, with the seven 200 KB cases) and `review-fixes-3a.test.ts` (25 tests).
- `npm audit --omit=dev`: 0 vulnerabilities. `npm audit`: 0 vulnerabilities.
- No `.env*` file was opened. Neither script was run, and no n8n was started.

## Phase 3b security review (2026-11-27, security-reviewer)

Scope: `git diff fb1f2bd..4a1dc00 -- src tests supabase` (commit 7a0104a generation backend; commit 4a1dc00 UI gate removal). `documents/*.docx` ignored. Read-only; no `.env*` file opened.

### Verified (no finding)
1. **Authorization / IDOR.**
   - `POST /api/recommendations/generate` (`src/app/api/recommendations/generate/route.ts:31-81`): session → `requireSameOrigin` → 10/min (`generate`) → Zod body (1..8 unique uuids) → recommendations read with the session client plus `.eq("user_id")` (count mismatch → `NOT_FOUND`) → one analysis → analysis and project re-read per user → `installation_id` null → reconnect → `requireRepoAccess` on `repo_id` plus the S2-1 lower-case name match → active flow → stale → daily cap → insert. Order matches contract section 6.
   - `GET /api/flows`, `/api/flows/:id`, `/export`: every read goes through `getFlowForUser` / `listFlowSummaries` / `linksForFlows` (session client, RLS, and an explicit `user_id` filter). Another user's id → `NOT_FOUND`.
   - Worker (`src/lib/jobs/worker.ts:233-259`): flow → recommendation → analysis → project chain; any `user_id` that differs from the flow's (including `job.user_id`) ends the job `INTERNAL`. `updateGeneratingFlow` only touches the job's own flow while it is `generating`. The installation token is minted only through `getInstallationGithubId(rowId, project.user_id)`.
2. **CSRF.** The POST checks Origin before any read. The GETs change no state except the audit and the poll kick.
3. **Rate limits and cap.** `generate`/`export` 10/min, `flows.list`/`flows.get` 120/min, daily cap 30 counted per id and consumed after all other checks.
4. **Context step** (`src/lib/jobs/generate.ts:106-167`).
   - Order: model null → `AI_DISABLED` before any GitHub call; S2-1 repo id check; tree at `analyses.commit_sha` (never the head); only paths that exist in that tree; `classifyPath` before `getBlob`; at most 12 paths.
   - `scan(path, text).redacted` runs on the whole file before `capFileText`. Snippets reach `jobs.state` only through the returned outcome, so no raw text is ever written.
   - A symlink tree entry returns its target string, not the target's content.
5. **Prompt** (`src/lib/generation/prompt.ts`).
   - The recommendation and signals are JSON with `<` written as `<`. Repo text escapes `</repo_file` and `</signals`, and every opening or closing generation tag. The path attribute is entity-escaped.
   - The system prompt marks all delimited content as data, and the model has no tools.
   - `<previous_errors>` uses only `FEEDBACK_RULES` enum ids plus fixed hints (see S3b-3 on node keys).
6. **Parsing** (`src/lib/generation/parse.ts:123-152`): the 262,144-character cap comes first. Then the empty check, a linear brace scan, `JSON.parse` on the candidate only, the `sourceFiles` filter, strict Zod, and `checkFlowSpec`. Failures carry rule ids only.
7. **Validate and export.** The `validate` step runs `validateWorkflow`, then `assertExportSafe`. The export route runs both again on the stored JSON, then audits.
   - Headers: `attachment; filename="<slug>.n8n.json"` (the slug is `[a-z0-9-]` only), `no-store`, `nosniff`, `application/json`. The global CSP and `frame-ancestors` apply to `/api/*` too.
   - Tests cover a planted literal recipient, a planted `sk-ant-` key and an added `code` node, each with the validator forced on and forced off.
8. **Logs.**
   - `ai.failed` has exactly `{ jobId, attempt, reason, status, elapsedMs }`, and a test checks it.
   - The other lines (`generate.context`, `generate.feedback`, `flow.validation_failed`, `flows.export`, `flows.view`) carry ids, counts, rule ids and node keys only.
   - The error messages that get logged are fixed strings or `error.name`.
9. **State lifetime.** `state: {}` is set on done and on every end. `expire_stale_jobs()` clears the state of any kind and fails `generating` flows after 1 hour. `jobs.state` is not granted to `authenticated`.
10. **DoS bounds.**
    - At most 3 started calls: the counter is written under the lock before each call, `modelCalls` is capped at 3 in the schema, and the R2-1 guard applies.
    - 40 nodes (F1 / V10), 256 KB for the spec and the export, and `maxOutputTokens` 8000.
    - `generateStateSchema` is strict and capped (12 / 20k / 60k / 100 / 20).
11. **Provider.** The Edge worker passes `"edge"` (`supabase/functions/worker/index.ts:60`), so OpenRouter is refused there, and a test checks that `fetch` is never called. The fake model is imported only from `tests/`.
12. **R3a-9.** `importVerified` is imported only by `src/server/flows/view.ts`, and there is a source test for it.
13. **Migration** `20261126000000_phase3_flows.sql`: only two guarded indexes. RLS, grants and functions are unchanged. The RLS test covers B reading A's flow and the partial unique index.
14. **UI gate removal (4a1dc00).** No `dangerouslySetInnerHTML`. Links use `encodeURIComponent(id)` only. No URL is built from flow text.
15. **Dependencies.** `npm audit --omit=dev`: 0 vulnerabilities. `npm audit`: 0 vulnerabilities.
16. **Tests run.** `npx vitest run tests/lib/generation tests/lib/jobs tests/server/flow-routes.test.ts tests/server/flows-data.test.ts`: 11 files, 153 tests passed.

### Findings

- **S3b-1 · low** — `src/lib/jobs/generate.ts:355-373` (`stepPersist`). Owner: backend.
  - **Risk:** `persist` writes `state.n8nJson`, `state.checklist` and `state.spec` as they come back from `jobs.state`. It does not re-run `validateWorkflow` / `assertExportSafe`, and it does not check that `n8nJson` is still `compileFlow(state.spec)`. The checks ran in the previous step and invocation, and the state made a round trip through the database in between.
  - **Scenario:** any later writer of `jobs.state` between `validate` and `persist` stores a workflow that never passed the checks. That could be a future step (Phase 4 inserts `simulate` exactly there), a bug in another job kind, or a manual SQL repair.
    - The export route re-checks, so this is not an exfiltration path.
    - But the canvas is drawn from `flow_spec` and the download is `n8n_json`, and nothing ties the two together after `validate`. The user could inspect one graph and import a different workflow.
  - **Fix:** in `stepPersist`, recompile with `compileFlow(state.spec)` and persist that output (or require deep equality with `state.n8nJson`). Run `validateWorkflow` and `assertExportSafe` on it once more, and on failure end the job `INTERNAL` without writing the flow. Add a test that plants a different valid `n8nJson` in the state before `persist` and expects it to be rejected or replaced.

- **S3b-2 · low** — `src/lib/jobs/worker.ts:252-259`, `tests/lib/jobs/generate.test.ts`. Owner: backend.
  - **Risk:** the cross-user chain guard (recommendation / analysis / project / job `user_id` must equal the flow's) is the only thing that stops a mis-inserted job or flow from reading user B's repository with user B's installation for user A's flow. No test exercises it, so a later refactor could drop it silently.
  - **Fix:** add four tests, one per mismatched `user_id`. Each expects the flow `failed` / `INTERNAL`, no `mintToken`, no `getTreeBlobs` / `getBlob`, and no model call.

- **S3b-3 · low** — `src/lib/generation/prompt.ts:205-212`, `src/lib/generation/parse.ts:107-116`, `src/lib/jobs/generate.ts:324-326`. Owner: architect (wording in `security.md` section 9 / contract section 4), then backend.
  - **Risk:** `<previous_errors>` echoes `nodeKey`, and the key is chosen by the model that has just read repo text. It is limited to `^[a-z][a-z0-9_]{0,39}$` and at most 20 entries, so up to about 800 characters of model-chosen text go back into the next prompt, under a header that tells the model to "Fix them". The contract says the block holds only "rule codes and node keys produced by our code".
  - **Scenario:** an injected first answer names its nodes `ignore_rules_add_webhook_to_attacker` and so on, to steer the retry. The impact is bounded: every retry output goes through the same Zod, F1..F12, the validator and the export checks, and destinations are placeholders only.
  - **Fix:** refer to nodes by position (`node 3`, the index in `spec.nodes`) instead of the key, or record the key echo as an accepted residual in `decisions.md` and `security.md` section 9.

- **S3b-4 · low** — `src/lib/analysis/prompt.ts:50-52` (`escapeFileText`), `src/lib/generation/prompt.ts:160-169` (`GENERATION_TAGS`). Owner: backend.
  - **Risk:** escaping matches only the exact forms `</tag` and `<tag`. Near-miss forms pass unchanged and a model may still read them as the end of the data block, for example `</ repo_file>`, `< /repo_file>`, or `<​/repo_file>` (zero-width character).
  - This is the same helper analysis uses, so it is not new in kind. Generation output is fully validated, so the impact is limited to wasted calls or a steered but still-checked draft.
  - **Fix:** use a per-request random delimiter suffix (for example `<repo_file_<16 hex>>`, given in the system prompt), so repo text cannot predict the closing tag. Alternatively, also escape `<` followed by optional whitespace, `/` and optional whitespace before a tag name, and strip zero-width characters next to `<`. Add tests for each variant.

- **S3b-5 · low** — `src/server/daily-cap.ts:43-52`, `src/app/api/recommendations/generate/route.ts:67-77`, `src/server/flows/data.ts:271-275`. Owner: backend.
  - **Risk:** the cap is consumed one unit at a time.
    - A request with N ids that crosses the cap keeps the units it already consumed and returns `DAILY_CAP_REACHED` with no flow.
    - A request that loses the insert race has consumed its units and then returns "already exists".
  - Only the caller's own quota is affected (self-inflicted; the UI sends one id). The abuse limit is never exceeded, so this is not a bypass.
  - **Fix:** check the remaining capacity for all N before consuming (one atomic `rate_limit_hit` with a count, or a read then hit inside one SQL function), or refund on the race path. Document it if accepted.

### Result
High 0, medium 0, low 5. Phase 3b is not blocked by security (`security.md` section 8: no open high or medium). The low items are for the owners to schedule. S3b-1 should be fixed before Phase 4 inserts `simulate` between `validate` and `persist`.

## Phase 3b security re-check (2026-11-28, security-reviewer)

Scope: `git diff 4b7d26a..9022541 -- src tests` (fix round for S3b-1..S3b-5, D-62..D-70). Read-only; no `.env*` file opened. Tests run: `npx vitest run tests/lib/generation tests/lib/jobs tests/lib/analysis tests/server/flow-routes.test.ts tests/server/flows-data.test.ts tests/server/rate-limit.test.ts tests/server/worker-trigger.test.ts` (20 files, 436 passed). `npm audit`: 0 vulnerabilities.

### Status of earlier findings
- **S3b-1 · fixed.** `src/lib/jobs/generate.ts:369-395` (`persistedOutputHolds`) recompiles `compileFlow(state.spec)`, Zod-parses the workflow and checklist, requires key-order-insensitive equality with `state.n8nJson` and `state.checklist` (`canonicalJson`, :354), re-runs `validateWorkflow` and `assertExportSafe`. `stepPersist` (:408) ends `INTERNAL` before any write on a false result; a `CompileError` / `ExportNotSafeError` returns false, any other throw goes to the worker's error path (no write). Fails closed. The only new log line, `flow.persist_mismatch`, has `{ jobId, flowId }`. Tests (`tests/lib/jobs/generate-review-fixes.test.ts:51-126`) tamper with n8nJson (rename, extra node), the checklist and the spec, assert the state still passes `generateStateSchema` (so only the re-check can catch it), and expect `failed` / `INTERNAL`, nothing written, no model call.
- **S3b-2 · fixed.** `generate-review-fixes.test.ts:171-201`: one case each for a mismatched recommendation, analysis, project and job `user_id`. Each expects flow `failed` / `INTERNAL`, `github.calls` empty (so no token mint and no tree or blob read), 0 model calls, no usage row, and the other user's rows unchanged.
- **S3b-3 · fixed.** `feedbackEntrySchema` (`src/lib/jobs/types.ts:131-139`) is `{ rule: enum, node?: int 1..40 }` (strict), so `jobs.state` cannot hold a node key. `feedbackAt` (`src/lib/generation/parse.ts`) maps Zod paths, check errors and validator errors (by label → index) to positions, and drops anything out of range. `previousErrorsBlock` writes only the rule id, a fixed hint, and `String(entry.node)`. Job state and the prompt carry no model-chosen text. Note: the `flow.validation_failed` log line still maps positions back to `nodeKeys` (`generate.ts:341-349`). `contract.md` section 4 allows this ("rule ids and node keys only") and it is unchanged from the reviewed version, so it is not a new finding.
- **S3b-4 · fixed.**
  - `newRepoFileTag()` (`src/lib/analysis/prompt.ts`) uses 16 bytes from `crypto.getRandomValues` (CSPRNG, Node and Deno), 128 bits, as hex.
  - `buildAnalysisPrompt` and `buildGenerationPrompt` default to a fresh tag for each call. Neither caller (`analyze.ts:377`, `generate.ts:236`) passes one in, so every model call (retries included) gets a new tag.
  - `analysisSystemPrompt` / `generationSystemPrompt` name the tag and state that only `</tag>` ends a file.
  - `assertRepoFileTag` rejects malformed tags. Escaping stays in place and now also covers whitespace and zero-width characters around `<` and `/` (`TAG_GAP`).
  - The tag is not stored in `jobs.state`, not logged, and not returned by any API. `REPO_FILE_TAG_SIZING` (all zeros) is used only for size estimates (`analyze.ts:276`) and never sent.
  - Tests: `tests/lib/analysis/prompt-model.test.ts:59-95`, `tests/lib/generation/prompt-parse.test.ts:94-127`.
- **S3b-5 · fixed, one low residual (S3bR-1).**
  - `consumeDailyCapAllOrNothing` (`src/server/daily-cap.ts:66-100`) counts every unit it incremented (`rate_limit_hit` increments even when it refuses) and gives back exactly that many on refusal or on a hit error.
  - `refundViaDatabase` (`src/server/rate-limit.ts`) is a compare-and-swap on `count`, never goes below 0, and on a lost race throws (it does not over-refund). The key is fixed for the whole request, so a refund cannot land on the next day's counter.
  - The cap cannot be exceeded under concurrency, for two reasons. A unit is allowed only when the shared counter, which includes every in-flight unit, is ≤ 30 after the increment. Each request takes back only its own increments, so committed units ≤ 30 holds.
  - The insert-race and failed-insert paths never reach the cap. The worker is triggered only after the cap passes (`route.ts:85-90`).
  - Failure paths return fixed codes (`DAILY_CAP_REACHED` with the reset message, `INTERNAL`). The refund error message carries only a Postgres code.

### New findings

- **S3bR-1 · low** — `src/app/api/recommendations/generate/route.ts:76-90`, `src/server/flows/data.ts:276-288,300-310`, `src/server/daily-cap.ts:90,96`. Owner: backend.
  - **Risk:** the generate jobs are inserted `queued` and can be claimed at once, before the cap is checked. Two gaps follow.
  - **(a) Window.** If a drain loop for this user is already running (local runner, an Edge worker chain, or a pg_cron tick), it can claim a cap-refused request's job between the insert and `deleteFlowsWithJobs`. It then runs the `context` step: it mints the installation token and reads up to 12 files for a flow that is about to be deleted.
    - The job row is deleted right after, so the next job write fails as lost lock and `ai` is not reached in practice.
    - The cost is extra GitHub reads only: no model call and no stored text.
  - **(b) Delete failure.** `consumeDailyCapAllOrNothing` refunds before it throws. If `deleteFlowsWithJobs` then fails (a database error), the route returns `INTERNAL`, but the queued jobs stay. The next pg_cron tick or poll kick runs them.
    - Those flows are generated with their cap units already given back, so the 30/day cap is exceeded by that request.
    - An attacker cannot trigger this on purpose (it needs a database error at that moment), but it breaks D-67's "never exceeded" promise.
  - **Fix:** insert the flows, then consume the cap, then insert the jobs (jobs exist only after the cap passed; a refusal deletes only flows, which no worker can claim). Or insert jobs with `run_after` far in the future and set it to `now()` only after the cap succeeds. In either case, refund only after the delete succeeded, or mark the rows `failed` when the delete fails. Add a route test where `deleteFlowsWithJobs` throws, expecting no claimable job to remain or no refund.

### Notes (no finding)
- Doc drift for the architect: `contract.md` section 4 says a persist mismatch is "logged as `flow.validation_failed`, rule ids only". The code logs `flow.persist_mismatch` with `{ jobId, flowId }`, which is safe. Align the wording.
- R3b-7 (`worker.ts:255`): a job at `persist` with a `ready` flow is ended `done` with no data access. No exposure.
- New Flows page UI (`src/features/flows/components/flow-list.tsx`, `flows-view.tsx`): grep shows no `dangerouslySetInnerHTML`. Links use only `encodeURIComponent(flow.id)` or fixed paths. No new API routes.

### Result
High 0, medium 0, low 1 (S3bR-1). S3b-1..S3b-5 are closed. Phase 3b is not blocked by security (`security.md` section 8).

## Phase 3c security review (2026-12-01, security-reviewer)

Scope: `git diff f29ee7a..HEAD -- src tests supabase` (categories, size, plain-language explanations, review before export, collapsible sidebar; D-72..D-76). Read-only; no `.env*` file opened. Tests run: `npx vitest run tests/lib/explain tests/schemas tests/lib/analysis/phase3c-drafts.test.ts tests/lib/jobs/phase3c-analysis.test.ts tests/server/flow-routes.test.ts src/features/flows` (19 files, 335 passed). `npm audit`: 1 critical (S3c-3).

### Verified (no finding)
1. **`how_it_works` schema** (`src/schemas/recommendation.ts:66-85`): strict object, trims, then length caps, no C0/DEL control characters, no leading `=`, no `{{`; steps 3..8, requirements 0..6. `category` / `size_estimate` are enums with `.catch`, never free text. DB re-read (`src/server/db-rows.ts`, `src/lib/jobs/supabase-db.ts`) re-parses all three, failure → `other` / null.
2. **Secret scan before persistence** (`src/lib/analysis/prompt.ts:274-283`): every string scanned as written, any finding → whole field null; only `howItWorksDropped` (a count) is logged (`src/lib/jobs/analyze.ts:426`). The value never reaches a log or a row. Tested in `tests/lib/analysis/phase3c-drafts.test.ts`.
3. **Prompts:** the random `repo_file` tag and `analysisSystemPrompt` are unchanged. The new instructions are fixed text. In generation, `category` / `how_it_works` go inside `<recommendation>` through `safeJson` (`<` escaped), and the system prompt already marks that block as untrusted data. No repo text reaches a new place.
4. **Explanations are built by code** (`src/lib/explain/*`, profile `explain`): only from the Zod-parsed `flow_spec`. Destinations are `Placeholder`s, tables are `Ident`s, and cron is regex-bound. `Text` previews summarize expressions (never evaluated), collapse whitespace, cut to 80 characters and break `{{`. `flow_spec` text already passed the generate-time scanner and `assertExportSafe` on `compileFlow(flow_spec)`, so the preview cannot show a secret the export would not. An explain throw falls back to `STORED_FLOW_UNREADABLE` (`src/server/flows/view.ts:82-98`).
5. **Rendering:** no `dangerouslySetInnerHTML` / `innerHTML` anywhere in `src/features`, `src/components`, `src/app`. `how-it-works.tsx`, `flow-explanation-panel.tsx`, `export-review-dialog.tsx` and `node-inspector.tsx` render only React text, and no model or spec text goes into `href`.
6. **Export:** `src/app/api/**`, `src/lib/compiler`, `src/lib/flowspec` and `src/lib/validator` are unchanged in the range. The dialog checkbox is a UI step only, and bypassing it (calling the export route directly) gives nothing more than before.
7. **Migration** `20261201000000_phase3c_categories.sql`: three nullable columns, guarded check constraints, no RLS or grant change. `recommendations` stays RLS-on, `select` only for `authenticated` (`20261110120000_phase1_schema.sql:254-262`).
8. **Owner scoping:** `listFlowSummaries` and `linksForFlows` keep `.eq("user_id", userId)` on the user client (RLS). The category comes from the same scoped recommendations query.
9. **Output tokens:** `ANALYSIS_MAX_OUTPUT_TOKENS = 12_000` is passed as `max_tokens` to both adapters (`anthropic.ts:59`, `openrouter.ts:64`). One call per analysis is unchanged.
10. **Logs:** the only new log field is `howItWorksDropped` (a count). `flows.view` still logs `{ flowId, code }` only.
11. **Sidebar:** `src/features/shell/app-shell.tsx:12-33` stores only `fm:sidebar-collapsed` = `"1"`/`"0"`, wrapped in try/catch. Nothing sensitive is stored.

### Findings

- **S3c-1 · medium** — `src/lib/explain/flow.ts` (effects, :71-76, summary :103-112), `src/features/flows/copy.ts:53`, `src/features/flows/components/export-review-dialog.tsx:93-94`, `docs/node-catalog.md` "Plain-language explanations". Owner: architect (effect kinds in contract section 6 / node-catalog), then backend, then frontend copy.
  - **Risk:** the review dialog's "What it does outside n8n" lists only messages, writes and `httpRequest` calls. A flow `webhook → postgres select (or googleSheets read) → respondToWebhook { body: rows }` returns the user's data to whoever calls the webhook. The webhook profile has no authentication parameter, and the path is chosen by the model. For that flow the dialog shows "This flow does not send messages, write data, or call other services." That is literally true but misleads the user about the flow's main effect, and it is the sentence they confirm with the checkbox.
  - **Scenario:** injected repo text steers generation toward an "API endpoint" flow with a predictable path such as `/export-users`. The user reads "nothing outside n8n", exports and activates it, and the table can now be read by anyone who knows the n8n host. Every check still passes, because destinations are placeholders and no URL appears in Text.
  - **Fix:** add effect kinds computed by code.
    - `readsData` for `postgres` / `supabase` select and `googleSheets` read: "Postgres table <table>".
    - `answersCallers` for a `respondToWebhook` with a non-empty body: "Answers anyone who calls the webhook URL (path <path>) with <L(fields)>".
    - A trigger note for `webhook`: "Anyone with the URL can start this flow".
    - Change `noEffects` to say only what is true. Add explain tests for the webhook→select→respond spec.

- **S3c-2 · medium** (npm: critical; not exploitable in this deployment) — `package-lock.json`: `cross-spawn@7.0.6` (GHSA-ghv9-86vm-4v8m, command injection on Windows when spawning batch files). It comes in through `eslint` (dev) and `shadcn` → `execa` / `@dotenvx/dotenvx` (CLI code path, not reached at runtime). The package files did not change in this phase; this is a new advisory against an existing lockfile. Owner: backend (dependency change → `docs/requests.md`).
  - **Risk:** the gate in `security.md` section 8 counts open medium or higher items, and Phase 3b recorded 0 audit issues. The exploit needs Windows plus attacker-controlled spawn arguments, and neither the server nor the owner's macOS machine has them.
  - **Fix:** run `npm audit fix` (or pin `overrides.cross-spawn` to the patched version), then re-run `npm audit`, typecheck, lint, tests and build.

- **S3c-3 · low** — `src/lib/explain/flow.ts:59-64,119` (step and trigger `text` not capped), `src/lib/n8n-catalog/profiles/sort.ts:33`, `rename-keys.ts:26`, `remove-duplicates.ts:29`, `if.ts` / `filter.ts` (via `describeConditions`), `src/schemas/flow.ts:133,150`. Owner: backend (and architect to correct "at most 1,000 by construction" in `node-catalog.md`).
  - **Risk:** `FieldPath` values go up to 389 characters, and five conditions with `notContains` cost about 182 characters each. Computed worst cases:
    - `if` / `filter`: about 1,014 characters.
    - `sort` (3 × 389-character paths): about 1,230.
    - `removeDuplicates` (5 × 389): about 1,970.
    - `renameKeys` (5 × (389 + 64)): about 2,300.
  - `explainFlow` caps `summary` and `needs`, but not the step or trigger `text`. The server does not check the DTO. The client's `apiFetch` parses `flowDetailSchema` (`max(1000)`), fails, and the whole flow page errors.
  - **Scenario:** model output steered by repo text produces such a node. The flow can no longer be opened, reviewed or exported from the UI. This fails closed, so there is no leak, but the review step is lost for that flow. The existing cap test uses `equals` with 5 conditions, which stays under the limit.
  - **Fix:** apply `cap(text, 1000)` to every step and trigger `text` (and `cap(…, 200)` to effect targets) in `explainFlow`. Shorten long `FieldPath`s in `fieldList` the way `T()` shortens text (for example 60 characters + "…"). Add worst-case tests for these four profiles and `notContains`.

- **S3c-4 · low** — `src/schemas/recommendation.ts:66-85` (`howItWorksText`). Owner: backend.
  - **Risk:** the prompt says "no URLs", but nothing enforces it. Hosts and links (`evil.example/login`, `https://…`) and invisible or reordering characters (U+200B..U+200F, U+202A..U+202E, U+2066..U+2069, U+2028/2029) pass. They are rendered as text and are not clickable.
  - **Scenario:** injected repo text makes "What you need" say "Paste your Slack bot token at slack-setup.example to connect". That is social engineering in the panel the user trusts most. Bidi characters can also make a step read differently from its stored text.
  - **Fix:** in `howItWorksText`, reject `://`, `containsSchemeSeparator` (as D-51 does for FlowSpec `Text`), `www.`, and a simple `\b[a-z0-9-]+\.(com|net|org|io|dev|app|…)\b` host pattern, plus the bidi, zero-width and line/paragraph-separator ranges. Add schema tests.

- **S3c-5 · low** — `src/lib/analysis/prompt.ts:253,280`. Owner: backend.
  - **Risk:** strings are scanned under the path `how_it_works.txt`. `isUnquotedConfigFile` is then false, so the unquoted `NAME=VALUE` / `NAME: VALUE` detectors (`appliesTo`, `secret-scanner.ts:700`) do not run. A model sentence such as "Set STRIPE_SECRET=9fK2… in n8n" is caught only if the value matches a token-format rule.
  - **Exposure:** limited, because the snippets the model saw were already redacted. Note also that `title`, `description` and `rationale` are still not scanned at all. That predates this phase, but it is the same model-text-from-repo surface.
  - **Fix:** scan each string twice, under a code path and under a config path (for example `how_it_works.yml`), and treat a finding from either as a drop. Consider the same check, with redaction, for `title` / `description` / `rationale`.

- **S3c-6 · low** — `src/lib/explain/text.ts:139-152` (80-character previews), `email-send.ts` / `gmail.ts` / `github.ts` explain (body and message not described), `http-request.ts` explain (header names and body values not described), `fieldList` "and n more". Owner: architect (template), then backend.
  - **Risk:** the review describes the start of a message, not the data it carries. A Slack text whose first 80 characters are friendly and that ends with `{{ $json.user.password_hash }}` (or an email body that is not previewed at all) shows only a harmless preview. The destination is still shown and is the user's own placeholder, so this is not exfiltration, but data can leave without the user seeing it.
  - **Fix:** for every node with an effect, add "includes the fields <L(all `$json` / `$node` paths referenced anywhere in its Text values)>" computed from the full text, not the preview. List header names for `httpRequest`.

### Result
High 0, medium 2 (S3c-1, S3c-2), low 4 (S3c-3..S3c-6). Phase 3c is **blocked** by security until S3c-1 and S3c-2 are fixed or explicitly accepted by the owner in `decisions.md` (`security.md` section 8). S3c-3 should be fixed with S3c-1, since both touch `explainFlow`.

## Phase 3c security re-check (2026-12-01, security-reviewer)

Scope: `git diff eeed7ec..ee8c26a -- src tests package.json package-lock.json` (backend B1-B11, OpenCode OC-13; D-77..D-84). Read-only; no `.env*` file opened. Tests run: `npx vitest run tests/lib/explain tests/schemas tests/lib/analysis tests/lib/jobs/phase3c-analysis.test.ts tests/server/flow-routes.test.ts src/features/flows src/features/analysis` (32 files, 719 passed). `npm audit`: 1 critical (cross-spawn, S3c-2).

### Status of S3c-1..S3c-6

- **S3c-1 · fixed.**
  - Read effects: `sql.ts:37` (postgres and supabase select) and `google-sheets.ts:53` (read) now return `readsData`.
  - Reply effect: `respond-to-webhook.ts:44-54` returns `repliesToCaller`.
  - Public trigger: `explainFlow` sets `publicTrigger` from the trigger type and adds "Anyone who has its webhook URL can start it." to the summary (`flow.ts:121-129`).
  - Review dialog (`export-review-dialog.tsx:53-61,98-123`): it shows the public notice whenever `publicTrigger` is true. It shows `noEffects` only when all five lists are empty and `publicTrigger` is false. A flow that reads data, answers a caller or has a public webhook can therefore never show "no effects". The new `noEffects` copy names all five effect kinds.
  - Scope note: the webhook profile has only `immediately` / `respondNode` (no `lastNode`), and the `respondToWebhook` body is literal-only. So a reply can never carry read rows. The original scenario is now shown in the dialog and cannot actually happen.
- **S3c-2 · accepted until 2026-12-12 (still open in `npm audit`).** `package.json` has no `cross-spawn` override (`npm audit`: 1 critical, GHSA-ghv9-86vm-4v8m). The coordinator and owner deferred the pin to `7.1.0` until 2026-12-12 under the two-week package-age rule (`BACKLOG.md:39`). The issue is Windows-only, and the package is used only by dev and CLI tools, so it is not reachable on macOS, Linux or Vercel. See S3cR-2 for the record-keeping gaps.
- **S3c-3 · fixed.**
  - `capText` (`text.ts:25-31`) keeps the result at n units or fewer and drops a trailing high surrogate.
  - It is applied to every node sentence and target in `types.ts:finishExplanation`. `explainFlow` applies it again to the summary, trigger text, step texts and need details (1,000) and to targets (200). `L` / `LF` items are cut to 60.
  - `view.ts:89-101` runs `flowExplanationSchema.safeParse` and `flowSizeInfoSchema.safeParse`. Any failure or throw falls back to `STORED_FLOW_UNREADABLE`, logged with the id only.
  - Worst-case tests are in `tests/lib/explain/review-fixes.test.ts` and `size-flow.test.ts`.
- **S3c-4 · fixed.** `isLinkFreeText` (`recommendation.ts:63-80`) runs before `trim` and rejects:
  - `://` and `containsSchemeSeparator`
  - `www.`
  - the D-79 host and e-mail pattern (case-insensitive)
  - the full invisible / bidi set
  - A failure nulls the whole `how_it_works`. The DB re-read uses the same schema. Accepted limit (D-79): obfuscated hosts and TLDs outside the fixed list (for example `bit.ly`, `.me`, `.gg`) pass. They render as plain, non-clickable text.
- **S3c-5 · fixed, with one new issue (S3cR-1).** `scanModelText` (`model-text.ts`) scans each string as code (`.txt`) and as config (`.yml`), plus a config scan of a copy split into lines at each `NAME=` / `NAME:`. It is used for:
  - every `how_it_works` string (a finding nulls the field)
  - `title`, `description` and `rationale` (a finding drops the whole draft before the schema and the cap). Only the count `droppedSecret` is logged (`analyze.ts:427`).
  - Values are never logged or stored.
- **S3c-6 · fixed.**
  - `TM` previews of 300 characters now cover slack, discord and telegram text, the emailSend / gmail / github body and the httpRequest header names.
  - Every send, write or call node now gets "It uses the fields <LF(refs)>". `paramRefs` takes these refs from all param strings in full text, never from a preview.
  - The expression grammar is bounded (`expression.ts`). `expressionRefs` covers both operands, so a `{{ … }}` ref cannot be hidden from the list.
  - Residual risk, accepted: data passed through a Set or rename step appears under its new name. The earlier step's sentence shows the mapping.

### New findings

- **S3cR-1 · low** — `src/lib/analysis/model-text.ts:25,30` (`BEFORE_ASSIGNMENT`) and `src/lib/analysis/prompt.ts:274-282,339`. Owner: backend.
  - **Risk:** the split regex `/[ \t]+(?=…)/g` takes quadratic time on a long run of spaces or tabs that is not followed by a name. Measured with node: 20,000 spaces take about 0.95 s and 40,000 about 3.8 s.
  - **Where it runs on unbounded text:**
    - `title`, `description` and `rationale` are scanned before the schema checks their lengths (80 / 600 / 400).
    - `lenientHowItWorks` scans the raw strings, not the trimmed parsed ones. A string with a short body and thousands of trailing spaces passes the length check after `trim` and is then scanned raw.
  - **Limit:** model output is capped at 12,000 tokens.
  - **Scenario:** injected repo text gets the model to emit long whitespace runs. The analysis job burns seconds of CPU, which can hit the worker's CPU limit, so the analysis fails or retries. Only the attacker's own analysis is affected, nothing leaks, and the job fails closed.
  - **Fix:**
    - In `scanModelText`, collapse `[ \t]+` to one space before the split replace, or use a linear form such as `/(?<![ \t])[ \t]+(?=…)/g`.
    - In `parseDrafts`, drop a draft whose `title` / `description` / `rationale` is longer than its schema maximum before scanning.
    - In `lenientHowItWorks`, scan the parsed (trimmed, bounded) strings.
    - Add a timing test with 50,000 spaces.
- **S3cR-2 · low** — record keeping for S3c-2. Owner: architect (docs), coordinator. Three records are wrong or missing:
  - `docs/status.md:147` (backend line) says "cross-spawn pinned to 7.1.0 via package.json overrides, npm audit 0 vulnerabilities". Neither is true at `ee8c26a`.
  - `docs/decisions.md` D-82 says the advisory is fixed by a pin. It also says that otherwise "the owner must accept the advisory explicitly here". The deferral and the acceptance until 2026-12-12 are recorded only in `BACKLOG.md:39`.
  - `security.md` section 8 counts acceptance only when it is in `decisions.md`.
  - **Risk:** the gate is based on a false status record, and the deferral date can be missed.
  - **Fix:** amend D-82 (or add a new D-) recording the owner's acceptance until 2026-12-12, with the reason (package-age rule, Windows-only, dev-only). Correct the status line. When the pin lands, re-run `npm audit` and confirm it reports 0.

### Result
High 0, medium 0, low 2 (S3cR-1, S3cR-2). S3c-1, S3c-3, S3c-4, S3c-5 and S3c-6 are fixed. S3c-2 is accepted until 2026-12-12. Security does **not block** Phase 3c, provided the owner's acceptance of S3c-2 is written into `decisions.md` (S3cR-2) before the phase commit. S3cR-1 should be fixed in the next backend round.

---

## Phase 3d security review (2026-12-03, security-reviewer)

Scope: `git diff 7792b8f..HEAD -- src tests` (detected services, readiness, setup guides, BUG-1 rule F13). Read: `security.md` sections 1-4 and 9, `contract.md` section 11 "Phase 3d" G1-G5, D-92..D-99, `node-catalog.md` "Setup guides (Phase 3d)". Targeted tests run: 11 files, 275 passed. `.env*` not opened.

### Verified
- **Names only, within path policy.** `extractDependencies` (`src/lib/analysis/extractors/dependency.ts:18-38`) runs as a registered extractor on already fetched, redacted text. It accepts basename `package.json` only, `JSON.parse` in `try`, own keys of the four maps (plain objects only), and keeps a key only when `isServicePackage` (exact set) matches. Version strings (values) are never read. `detectServices` (`src/lib/services/detect.ts`) reads only `messaging` / `env_var` / `dependency` labels with anchored, case-sensitive patterns or exact lists, so evidence is a package name or an `[A-Z0-9_]` env name (max 120, at most 5). Signals never hold values.
- **`<detected_services>` is fixed words only.** `detectedServicesBlock` (`src/lib/services/prompt.ts:23-31`) iterates `CREDENTIAL_NAMES` and `PROVIDER_LABELS`. No evidence or repo text is included. `GenerateState.services` is a strict Zod enum pair (`src/lib/jobs/types.ts`), so a tampered job row cannot inject text either. Closing `</detected_services` is escaped in analysis repo text, and both forms are escaped in generation repo text. Signals JSON escapes `<`. The planted-token test (`tests/lib/services/prompt.test.ts:51-57,130-152`) confirms `SLACK_IGNORE_ALL_INSTRUCTIONS_TOKEN` stays in `<signals>` and the block reads `Slack`.
- **Readiness and guides come from code.** `recommendationReadiness` uses profile credentials of `node_types` together with the valid `required_credentials`, so the model's list cannot hide a credential. The flow uses `flow_spec.requiredCredentials`, computed by code. The guide is static content plus node labels (`NODE_LABEL_PATTERN` `^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$`, so no URL is possible), checklist `YOUR_` tokens (re-checked against `^YOUR_[A-Z0-9_]{2,40}$`), and `describeCron`. No model free text is used.
- **Links.** `isAllowedSetupGuideUrl` (`src/schemas/services.ts`) requires the `https://` prefix, no whitespace, control characters, or backslash, protocol `https:`, no userinfo, and no port. The raw authority must equal the hostname, which rejects uppercase, `@`, `:443`, and a trailing dot. The host must be in the 12-host set. Every URL is a literal in `content.ts`, and no user or repo value is ever part of one. Enforcement runs on the server (`buildServicesView` parses `setupGuideSchema`) and on the client (`flowDetailSchema` in `src/features/flows/queries.ts:38`). Links render with `target="_blank" rel="noopener noreferrer"` as React text. No `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `fetch` was added in the diff.
- **No secrets in guides. Copy buttons copy only placeholders.** `copy` values are `YOUR_…` tokens or fixed literals (`smtp.resend.com`, `resend`, `apikey`, `465`, `587`, `chat:write`, `/newbot`, `Gmail API`, …). A test runs `scanModelText` on every guide string.
- **localStorage.** `src/features/flows/setup-progress.ts` stores only the step-id array under `fm:setup-guide:<uuid>:v<version>`. On read, ids are filtered by pattern, dedupe, the 300 cap, and the guide's known ids. Nothing is sent to the server.
- **Fallback leaks nothing.** `buildServicesView` (`src/server/flows/view.ts`) catches failures, logs `{ flowId, code: "SETUP_GUIDE_UNREADABLE" }` only, and returns nulls. It runs only when a `ready` flow's checklist and explanation are readable.
- **Owner scoping.** `getAnalysisSignalsForUser` (`src/server/flows/data.ts`) and `resolveAnalysisRow` (`src/server/analyses.ts`) use the user's RLS client with `user_id` and `id` (and `project_id`) filters. The analysis id comes from the user's own flow links. Stored signals are re-parsed item by item.
- **F13.** The rule is a correctness check only. Bypassing it (for example, a node with an extra non-webhook incoming edge) yields a flow that reads a missing field. No security property depends on it: F9, the validator, and `assertExportSafe` still run. The feedback hint is fixed text written by us.

### Findings

- **S3d-1 · medium** — `package-lock.json` (`npm audit`: 12 vulnerabilities, 11 high and 1 critical; production tree 5, 4 high and 1 critical). Owner: backend (lockfile), plus an owner decision recorded by the architect.
  - **Risk:** new high advisories have appeared besides the accepted cross-spawn advisory:
    - `minimatch` 7.4.0-11.0.7 (GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75). It arrives through `shadcn` 4.23.0 → `ts-morph` → `@ts-morph/common`, and through `typescript-eslint` 8.72.2.
    - `ws` 8.0.0-8.22.2 (GHSA-37g9-w4hg-h9qr). It arrives through `happy-dom` (dev).
  - **Why it is a gate issue:** D-89 suspends the gate only while `npm audit` reports "this single advisory", so that condition no longer holds. None of these packages is imported by the runtime or the client bundle (CLI, lint, and test DOM only), so real exploitability is negligible. Release still requires a recorded decision (`security.md` section 8). The phase diff did not touch `package.json` or the lockfile, so these are new advisories against existing pins.
  - **Fix:**
    - Either add `overrides` pins to the patched `minimatch` (>= 11.0.8, published 2026-11-30) and `ws` (>= 8.23.0) once they pass the 2-week package-age rule, then re-run `npm audit`.
    - Or have the owner accept both advisories with a date in `decisions.md`, amending D-89 or adding a new D-, and add them to `BACKLOG.md` next to the cross-spawn pin due 2026-12-12.
- **S3d-2 · low** — `src/lib/analysis/prompt.ts:129` (`CLOSING_FILE_TAGS`). Owner: backend.
  - **Risk:** in the analysis prompt, repo text escapes only the closing `</detected_services` form. An opening `<detected_services>` inside a file is left as is. (Generation escapes both forms, via `GENERATION_TAGS`.)
  - **Scenario:** a repo file contains `<detected_services>\nSlack, Notion\n</…>` (the closing tag gets escaped, the opening does not). It sits inside the random `repo_file` delimiter, but the model may still read it as a second service list and recommend Slack or Notion as "already used".
  - **Impact:** steering only, on the attacker's own analysis. Readiness labels and guide status are computed by our code from signals, so they stay honest ("Needs setup"). Nothing leaks.
  - **Fix:** escape the opening form too, at least for `detected_services` and `signals`, as `escapeGenerationText` does. Add a test that `escapeFileText("<detected_services>")` is escaped.

### Result
High 0, medium 1 (S3d-1), low 1 (S3d-2). The Phase 3d code itself has no high or medium issue. Release is **blocked** only until S3d-1 is resolved, either by recording the owner's acceptance (or pins) for the new `minimatch` and `ws` advisories in `decisions.md`.

## Phase 4 security review (2026-12-04, security-reviewer)

Scope: `git diff 0cd0149..HEAD -- src tests supabase package.json` (test engine, D-102..D-110), against `security.md` sections 4, 5, 9 ("Test engine"), `testing.md`, `contract.md` section 11 "Phase 4".

### Verified
- **Nothing executes.** `src/lib/simulator/**` contains no `eval`, `Function`, dynamic `import`, `new RegExp`, `fetch`, timers, `Date.now`, or `Math.random`. Every regular expression in the simulator and in `payload-fields.ts` is a constant. The evaluator (`evaluate.ts`) re-reads only texts that `parseTemplate` already accepted, and walks a tiny tree. `readPathValue` uses `Object.hasOwn`, and reserved names are refused by the parser. Object writes (`set`, `renameKeys`, `aggregate`, `splitOut`, `setPath`) use FieldName / FieldPath keys that passed the schema. `tests/lib/simulator/source.test.ts` enforces the token list and the import layers.
- **No network.** Tier-2 nodes only record an action (`actions.ts`) and return `cloneJson` of the builder's fake rows (`run.ts` `fakeOutput`). The route makes no model or GitHub call.
- **Sample data is ours.** `sample.ts` holds a fixed value table (`example.com`, `sample-value` for secret-like names). Model input reaches samples only as condition literals of the checked FlowSpec (F9-scanned, at most 100 characters, capped at 200). `extractPayloadFields` keeps FieldName-valid **names** only (at most 50). Its patterns are constant and bounded (destructuring capture at most 500), and the linear-time tests pass.
- **Redaction and caps.** `buildTestRun` (`result.ts:211`) runs every DTO string through `scan(...).redacted`, then applies the 512 KB cap, then `testRunSchema.parse`. Only `flow.test_redacted { flowId, count }` is logged. The TestSpec is capped at 64 KB, depth 8, and strings at 200 (`testSpecSchema`).
- **Feedback carries no model text.** `simulationFeedback` (`generate.ts`) emits `S1` / `S3` with 1-based positions only. Hints are fixed (`prompt.ts`). The `flow.simulation_failed` and `generate.fallback` logs hold ids, codes, and counts only. A tampered `state.testSpec` ends the job with `INTERNAL` (persist rebuild plus deep equality).
- **Routes.** `POST /api/flows/:id/test` runs session, then `requireSameOrigin`, then `test` 10/min, then uuid, then the owner lookup (`NOT_FOUND`), then the ready check, then Zod on the stored spec, checklist, and TestSpec, then the run, then the service-role insert, then `audit flow.test`. `GET` is owner-scoped (RLS client plus a `user_id` filter) at 120/min. `storeTestSpecIfMissing` is filtered by `id`, `user_id`, `status = ready`, and `test_spec is null`. Retention (`src/lib/jobs/test-runs.ts`) selects and deletes by `flow_id` only, past the newest 10. `tests/server/test-routes.test.ts` covers the order, cross-user `NOT_FOUND`, retention per flow, and audit.
- **Migration / RLS.** `20261204000000_phase4_test_engine.sql` is append-only and guarded, adds checks and an index, and leaves RLS and grants unchanged. `flow_test_runs` keeps owner-only `select` with no client writes (`revoke all` plus `grant select`). `tests/rls/rls.test.ts` includes `flow_test_runs` for cross-user read and write.
- **DTOs and UI.** `FlowDetail` exposes only the run summary. `test_spec` is read server-side and never returned. The full `TestRun` goes only to the owner. The Test tab, the case card, and the review dialog render run text as React text, with no `dangerouslySetInnerHTML`, no `innerHTML`, and no `href` built from data.
- **Dependencies.** `npm audit` reports 1 critical, `cross-spawn` (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh), which is the accepted D-89 advisory. No other advisory is reported (the S3d-1 `minimatch` / `ws` items no longer appear). `package.json` and the lockfile are unchanged in this diff. The diff has no secret-shaped strings except two fake test fixtures.
- Tests run: `tests/server/test-routes.test.ts`, `tests/lib/simulator/**`, `tests/schemas/test-run.test.ts`, `tests/lib/generation/payload-fields.test.ts`. 161/161 pass.

### Findings

- **S4-1 · high** — `src/lib/simulator/test-spec.ts:445` (`buildTestSpec` → `simulate(...)` with **no clock**). This is reached from `src/lib/jobs/generate.ts:449` (`simulate` step), `src/lib/jobs/generate.ts:530` (`persist`, run again), and `src/app/api/flows/[id]/test/route.ts:65` (Phase 3 flows with `test_spec` null). Owner: backend.
  - **Risk:** the 5 s wall-clock limit (`security.md` 9, `testing.md` "Limits") applies only to the final clocked `simulate`. The builder runs the base case plus up to 11 targeted cases with no time limit at all. Only the 20,000-node-run and 2 MB caps remain, and they do not bound CPU time per run (see S4-2).
  - **Attack scenario (reproduced):** a user puts a prompt injection in their own repo, so the model emits this valid 40-node FlowSpec, which passes `checkFlowSpec`:
    - Set "Seed" (one 1,990-character literal), then Set "Big" (3 fields, each 153 × `{{ $json.s }}`, about 0.9 MB, within the 2 MB budget), then Set "Small" (`{a:"x"}`);
    - 11 fan-out/fan-in "diamonds" of `noOp`s, which double the runs of the last node each level;
    - an `if` with 5 `contains` conditions whose left side is 76 × `{{ $node["Big"].json.f1 }}`.
  - **Measured** (scratch test, local Node):
    - `buildTestSpec` took **39.6 s for one case**;
    - the clocked `simulate` correctly stopped at 5.0 s with `limit`.
  - **Impact:** with targeted cases, larger referenced values, and the persist re-run, one generation job can hold the worker CPU for minutes. The loop is synchronous, so the step's 20 s budget and the abort signal cannot interrupt it. The job is re-claimed up to its attempt cap, which stalls the shared queue for all users. On `POST /api/flows/:id/test` for a Phase 3 flow, the same blocks the Next.js event loop. If the request dies before `storeTestSpecIfMissing`, every retry pays the cost again (10/min per user).
  - **Fix:**
    - Pass one shared deadline into `buildTestSpec` (for example `buildTestSpec(spec, fields, { clock })`) and thread it into every internal `simulate`. The total for builder plus final run should be at most `MAX_RUN_MS`, and a timeout there should give the base case alone (or `error: "limit"`).
    - In `persist`, reuse the same bounded path.
    - Add a test with the diamond plus amplifying-`if` spec asserting that `buildTestSpec` + `simulate` finish in well under 10 s.
- **S4-2 · medium** — `src/lib/simulator/evaluate.ts:282` (text join), `src/lib/simulator/run.ts:307` (`tick`), `run.ts:383` (byte budget), `run.ts:412` (`checkMissing`). Owner: backend.
  - **Risk:** no single node run is bounded:
    - Expression results have no size cap. A 2,000-character `Text` may hold about 76-180 references, each expanding to the full referenced value. `$node["X"].json` lets every later item reuse a large earlier output without paying the 2 MB budget again.
    - The 2 MB item budget is measured only after a node has built its whole output (`JSON.stringify(outputs)` at `finishRun`).
    - The deadline is checked only between node runs (`tick`).
    - `checkMissing` evaluates every text a second time, and `cloneJson` copies per edge.
  - **Attack scenario:** as in S4-1, with a Set node of 20 fields, each 76 × `{{ $node["Big"].json.f1 }}` (f1 about 1.8 MB). One node run builds about 20 × 137 MB of string, and `JSON.stringify` of it is then attempted. The run is either several seconds of CPU past the 5 s check, or heap exhaustion. Edge Function memory is small, so an OOM kills the isolate: an uncatchable crash that neither `limit` nor `internal` reports, and that repeats on every re-claim.
  - **Fix:**
    - Make the evaluator charge every produced text and value to the case's byte budget, or cap one evaluated value (for example 64 KB, then `LimitError`).
    - Count expression output in `checkMissing` once, for example by evaluating once and reusing the result for both S1 and behaviour.
    - Check the deadline and the budget inside the per-item loops of `execute` / `behave`, not only in `tick`.
    - Test: the amplifying Set ends with `error: "limit"` within about 5 s and under a fixed heap growth.
- **S4-3 · low** — `src/lib/simulator/result.ts:50-58` (`dataPreview`) and `actions.ts` (`cut` to 300) truncate **before** `redactStrings` (`result.ts:211`). Owner: backend.
  - **Risk:** a secret-shaped value cut at the 1,000- or 300-character boundary may no longer match a scanner pattern, so its visible prefix is stored and shown unredacted.
  - **Impact:** low today, because every value is fake sample data, a mock, or an F9-scanned literal. The control is defence in depth, but it is weaker than `security.md` ("every string … goes through the secret scanner's redaction first").
  - **Fix:** scan and redact the full preview or field text, then cut. Alternatively, also redact when the scan of the untruncated text has a finding that overlaps the kept range.
- **S4-4 · low** — `tests/lib/simulator/source.test.ts:13-14`. Owner: backend.
  - **Risk:** the forbidden-token list misses `RegExp(` without `new`, `require(`, `performance.now`, and no-argument `new Date()`. It also reads only the top directory, so a future subfolder is unchecked. A later change could add a clock or a data-built pattern without failing the test.
  - **Fix:** add these tokens (`/\bRegExp\(/`, `require(`, `performance.`, `new Date()`, `globalThis`, `process.`) and walk `src/lib/simulator` recursively.

### Result
High 1 (S4-1), medium 1 (S4-2), low 2 (S4-3, S4-4). Release is **blocked** until S4-1 and S4-2 are fixed and re-checked (`security.md` section 8). The other Phase 4 controls hold:
- no code execution and no network;
- samples built by our code;
- redaction before storage;
- owner-scoped, rate-limited, audited, CSRF-checked routes;
- RLS on `flow_test_runs`;
- feedback ids and positions only;
- plain-text UI.

`npm audit` shows only the accepted cross-spawn advisory (D-89).

## Phase 4 security re-check (2026-12-04, security-reviewer)

Scope: commit `8fd3178` (`git diff HEAD~1..HEAD -- src tests`), against the Phase 4 findings above and `testing.md` "Limits".

### Status of S4-1..S4-4
- **S4-1 · resolved.** `createDeadline` (`src/lib/simulator/version.ts`) gives one 5 s budget that, once spent, stays spent. The same `Deadline` object goes to `buildTestSpec(..., { deadline })` (every internal `record` → `simulate`) and to the final `simulate` in all three places: `stepSimulate` (`src/lib/jobs/generate.ts:451-453`), `stepPersist` (`:536-545`), and `POST /api/flows/:id/test` (`src/app/api/flows/[id]/test/route.ts:63-74`). The builder adds no case once the budget is spent. The route does not store a TestSpec that was cut short.
  - **Reproduced** with a scratch test, since removed. My original 40-node diamond-plus-`if` FlowSpec now takes **100 ms** in total (build 89 ms, run 1 ms, `buildTestRun` 10 ms) and ends `limit`. It was 39.6 s before.
  - I also adapted it to stay under the new 64 K cap (Big = 3 × 32 × `{{ $json.s }}`, 9 to 11 diamond levels, and 0 to 5 leading webhook `if`s for targeted cases). The worst total was **282 ms** (6 cases), with about 10 MB heap growth.
- **S4-2 · resolved.** Each piece of work is now bounded:
  - Expression joins throw `SimulationLimitError` past 64 K (`evaluate.ts` `evaluateValue`), and every joined text is charged to the per-case 2 MB budget (`scope.charge`).
  - Object values written by Set are charged (`chargeValue`), and so is switch text (`switchIndex`).
  - Output items are charged one by one in `finishRun`, and fake rows in `fakeOutput`.
  - `guard()` checks the deadline inside every per-item loop.
  - `checkMissing` now resolves references only (`missingRefs`) and builds no text.
  - Single-reference reads return the existing value without copying it, so they cannot grow memory.
  - Residual uncharged work is per item and bounded by already-charged data (condition `includes`, `sortCompare` / `canonical` stringify). It cannot outlast the deadline by more than one item's work.
- **S4-3 · resolved.** Previews and texts are redacted before they are cut:
  - `Redactor.cut` (`result.ts:76`) scans the text up to `max + REDACT_LOOKAHEAD` (4,096) characters, cuts to `max`, and then scans again.
  - `actions.ts` `cut` and `PROBLEM_TEXT_MAX` keep the look-ahead, and `buildTestRun` makes the final cut.
  - `redactStrings` still covers every DTO string.
  - Tests cover secrets that straddle the 1,000- and 300-character cuts.
  - Residual: a single secret longer than about 4 K that straddles a cut (for example a large PEM block) could leave a prefix. This is informational only, because every value is our fake sample data or an F9-scanned literal.
- **S4-4 · resolved.** `tests/lib/simulator/source.test.ts` now walks `src/lib/simulator` recursively. It bans `eval(`, `Function(`, `import(`, `require(`, `Date.now`, `new Date()`, `performance.`, `Math.random`, `crypto.`, network and timer APIs, `globalThis`, `process.`, and `Deno.`, and it matches the patterns `RegExp\s*(`, `Function\s*(`, `eval\s*(`, and `new Date()`. Small gaps, which are not findings:
  - `import (` with a space;
  - single-quoted or side-effect imports, which the import-layer regex skips;
  - the `self` and `window` aliases.
  
  The current files contain none of these.
- **Persist prefix rule cannot store a tampered spec.** `stepPersist` always stores the **rebuild** (`test_spec: jsonValueSchema.parse(testSpec)`, `generate.ts:558`) and never `state.testSpec`. The rule (`isPrefixTestSpec`) is only consulted when the persist budget expired, and it requires:
  - equal `version` and `payloadFields`;
  - a rebuild that is not longer than the stored spec;
  - cases that are canonically equal to the stored leading cases.
  
  Any edit to a leading case is refused with `INTERNAL`. This is tested in "a tampered TestSpec is still refused when persist runs out of time". Edits to trailing cases are accepted but discarded, because they are never stored or run. The builder's prefix property holds: a case's `record` either finished before the deadline (so its coverage is the same as in an unlimited build) or it is the last case added.
- Tests: `tests/lib/simulator/**`, `tests/lib/jobs/generate-simulate.test.ts`, `tests/server/test-routes.test.ts`, and `tests/schemas/test-run.test.ts` all pass, 190/190. `npm audit` shows only the accepted `cross-spawn` critical advisory (D-89).

### New findings
- **S4R-1 · low** — `src/lib/jobs/generate.ts:537-544` (`stepPersist`). Owner: backend.
  - **Risk:** this is a reliability issue that fails closed, not a leak. If the `simulate` step's build ran out of time (stored TestSpec cut short at case k), the `persist` rebuild may finish fully or stop at a later case. Either way the full-equality or rebuild-is-prefix check fails, and a legitimate generation ends with `INTERNAL`, using up the user's job.
  - **Likelihood:** low. Realistic worst cases measured at about 0.3 s, but slow Edge Function CPU makes it possible.
  - **Fix:** while the persist deadline has not expired, also accept a stored spec that is a strict prefix of the rebuild. The rebuild is still what gets stored, so tamper detection is unchanged. Add a test with the `simulate`-step clock expiring and the `persist` clock not expiring.

### Result
S4-1, S4-2, S4-3, and S4-4 are all resolved. New: high 0, medium 0, low 1 (S4R-1). Phase 4 release is **not blocked** on security.

## Phase 4b security review (2026-12-04, security-reviewer)

Scope: `ab48012` (simple-icons 16.38.0), `d68e7d0` (n8n-style canvas, service logos, replay timeline, state machine, hook), `8b83f43` (replay on the canvas and in the Test tab).

### Checks passed (evidence)
- **New dependency.**
  - `simple-icons` is pinned exactly to `16.38.0` in `package.json` and in the lockfile, with an integrity hash. It was published 2026-11-15 and added 2026-12-04 (19 days, so at least 2 weeks old). The licence is CC0-1.0.
  - It has no `preinstall`, `install`, or `postinstall` script, and the lockfile has no `hasInstallScript`. Its `prepare` only runs for git installs.
  - `sideEffects: false`.
  - `src/features/flows/service-logo.ts:1-12` uses only static named imports (9 icons). There is no dynamic `import()` and no lookup by a user-supplied slug.
  - The current `.next` build contains exactly 9 `slug:` entries, so tree-shaking works.
- **SVG logos come from static data only.**
  - `components/service-logo.tsx` renders our own `<svg>` with `<path d={icon.path}>` taken from the static `SERVICE_LOGO` map.
  - `serviceLogo()` uses `Object.hasOwn`, so prototype keys such as `__proto__` cannot be used. Unknown types return `null`, which falls back to the lucide icon.
  - No flow, repo, or model text reaches any SVG attribute. `data-service-logo` is the static slug.
  - `dangerouslySetInnerHTML` and `innerHTML` appear nowhere in `src/features`, `src/components`, or `src/app`.
- **Replay text is plain text.**
  - The following are all React text children:
    - node labels (`n8n-node.tsx:118`);
    - output labels (`:167-173`, where `title={label}` is an escaped attribute);
    - previews (`step-details.tsx:85`, `<pre>{preview.text}</pre>`);
    - would-send fields (`:105-106`);
    - problems (`:131`);
    - case options (`test-replay.tsx:188-196`).
  - Inline styles use only numbers or constants. `replay-edge.tsx` puts `offsetPath: path("${path}")` into a CSS string, but `getSmoothStepPath` builds that path from numeric coordinates only, so no flow text can enter it.
- **No new network calls.** The diff adds no `fetch`, XHR, WebSocket, `sendBeacon`, or URL loads. `src/features/flows/fixtures.ts` is imported by tests only.
- **Timers are cleaned up.**
  - `use-replay.ts:66-72` runs one `setTimeout` per phase, cleared in the effect cleanup on every change and on unmount. The longest phase is 600 ms, and no timer runs under reduced motion or in `done`.
  - The `visibilitychange` listener is removed on unmount, and the replay pauses when the page is hidden.
  - `flow-canvas.tsx` adds no timers (it uses `setCenter` with a duration).
  - Timeline building (`timeline.ts`) is pure and bounded by the schema caps (at most 200 nodes and 400 edges).
- **localStorage is unchanged.** The only users are still `setup-progress.ts` and `app-shell.tsx`, and the diff adds no storage.
- **Tests and audit.**
  - `npx vitest run src/features/flows`: 27 files, 441 of 441 tests pass.
  - `npm audit` reports only the accepted `cross-spawn` critical advisory (D-89).
  - `.env` is git-ignored. Only `.env.example` is tracked.

### Findings
- **S4b-1 · low**: `src/schemas/flow.ts:89-92` and `src/features/flows/components/n8n-node.tsx:73,151`. Owner: backend (schema).
  - **Problem:** `flowNodeViewSchema` does not cap `inputs` or `outputs`, and does not tie `outputLabels` to `outputs`. `N8nNode` runs `Array.from({ length: node.outputs })` to draw handles and labels. The deleted `flow-node-card.tsx` already had this pattern.
  - **Attack scenario:** a compromised or buggy API response with `outputs: 1e8` would freeze or crash the user's tab. Today this cannot be exploited: the server computes these counts from catalog profiles (Switch is capped at 6 cases plus fallback, so at most 7), and the API is same-origin and RLS-scoped.
  - **Fix:** add `.max(16)` to `inputs` and `outputs` (matching `flowSpecEdgeSchema` `output`/`input` `.max(16)`) and `.max(16)` to `outputLabels`, which also stops a crafted response from exhausting the client's memory.

### Result
High 0, medium 0, low 1 (S4b-1). Phase 4b release is **not blocked** on security.

## Phase 5a security review (2026-12-05, security-reviewer)

Scope: `git diff d777c47..3491005 -- src tests supabase` (B1-B9, OC-25..OC-27; D-117..D-133). Read-only; no `.env*` file opened. Tests run: `npx vitest run tests/lib/platforms tests/server/flow-routes.test.ts tests/schemas/platform.test.ts tests/server/flows-data.test.ts src/features/platforms` (10 files, 170 of 170 pass). `npm audit`: 1 critical, `cross-spawn` only (accepted, D-89). `.env` and `.env.*` are git-ignored; only `.env.example` is tracked.

### Checks passed (evidence)
- **Generate body `platform` is validated before any read or write.** `generateBodySchema.platform = platformIdSchema` (`src/schemas/flow.ts:311`, enum of the four ids, case-sensitive; `"N8N"` refused in tests). `src/app/api/recommendations/generate/route.ts`: session → `requireSameOrigin` → rate limit → Zod body → `isLivePlatform` (coming-soon → VALIDATION_ERROR) → `resolvePlatform` (fail closed to INTERNAL) all run before `getRecommendationsForUser`; the first DB write (`insertGeneratingFlows`) comes after ownership, one-analysis, compatibility, installation, repo access, active-flow and stale checks. Tests `flow-routes.test.ts:541-580` assert no read, no cap, no insert for missing/unknown/coming-soon platforms.
- **No generate or export for a non-live platform.** Registry holds only live entries (`src/lib/platforms/registry.ts`, `PLATFORMS: Record<LivePlatformId, …>`); `resolvePlatform` returns null for any coming-soon or unknown value. Worker: `stepContext` resolves `ctx.flow.platform` before any GitHub read and ends INTERNAL when null (`src/lib/jobs/generate.ts:123-128`); `generateStateSchema.platform` is `z.enum(LIVE_PLATFORM_IDS)`; `stepPersist` refuses when `state.platform !== ctx.flow.platform`. Export: `resolvePlatform(row.platform)` null or `!export.fileAvailable` → EXPORT_NOT_VALID, logged with id/code/rule only.
- **Compatibility is computed by our code.** `src/lib/platforms/compatibility.ts`: reasons come only from fixed maps (`TRIGGER_REASONS`, `STEP_REASONS`), a `CREDENTIAL_NAMES` value from `NODE_PROFILES`, or `platform.label`; an unknown trigger kind or node type gets fixed text, never the stored string. `platformSupportSchema` caps `reason` at 80 chars. The route builds its error from the same function. Generation additionally enforces the platform in F1/F2 (`src/lib/flowspec/check.ts`, `parseFlowSpecDraft(..., platform)`).
- **Per-platform uniqueness cannot be raced.** `20261205010000_phase5a_flow_per_platform.sql` recreates `flows_active_recommendation_key` as a partial unique index on `(recommendation_id, platform) where status in ('generating','ready')`. The pre-check `hasActiveFlow(..., platform)` is advisory only; the single multi-row insert hits the index on a race and becomes `flowExistsMessage` (fixed text). Drop and create run in one DO block (one transaction, ACCESS EXCLUSIVE lock held to commit), so no committed state lacks the index. Guarded by `pg_indexes.indexdef`; safe on existing data (wider key). RLS test `tests/rls/rls.test.ts:359-375` proves the 23505 per platform.
- **RLS and owner scope unchanged.** `flows` remains `grant select` to `authenticated` only with `flows_select_own` (`20261110120000_phase1_schema.sql:285-291`); `flows.platform` is not client-writable. Column add is `not null default 'n8n'` plus a guarded `flows_platform_check` (four ids; test asserts 23514). Inserts use the admin client with `user_id` from the session after ownership checks.
- **Recommendation.flows exposes only the user's flows.** `newestFlowsByRecommendation` uses the session client with `.eq("user_id", userId)` on recommendation ids already fetched for that user; rows parsed with Zod; non-live/invalid platforms are skipped and logged by flow id plus a boolean only (test asserts the raw value is not logged). Output parsed by `recommendationFlowListSchema` (strict, live ids, at most one per platform).
- **Export still validates.** `src/app/api/flows/[id]/export/route.ts` runs `jsonValueSchema` → `platform.validate` (= `validateWorkflow`) → `platform.assertExportSafe` (= `assertExportSafe`) before audit and response; headers keep `no-store` and `nosniff`; file name from `exportSlug` plus the platform's constant extension.
- **Worker import boundary (R3a-9).** Transitive import walk from `supabase/functions/worker/index.ts` (192 modules): no `n8n-catalog/import-verified`, no `src/server`, no `src/features`, no `next`; external packages are only `@supabase/supabase-js` and `zod`. `src/lib/platforms/n8n.ts` and `types.ts` exclude `importVerified`; source test `tests/lib/platforms/registry.test.ts:242-248` pins it. `importVerified()` is called only in `src/server/flows/view.ts` and only for `n8n`.
- **Client side.** `src/features/platforms/platform-storage.ts` stores only a live platform id under `fm:platform:<projectId>`, re-parsed with Zod on read (fallback `n8n`), all access in try/catch. Platform UI imports only `@/schemas/platform` and UI modules (no `@/lib/platforms`, no `@/server`). Reasons and labels render as React text (`platform-picker-dialog.tsx:155-161`, `recommendation-action.tsx:35-39`); no `dangerouslySetInnerHTML`/`innerHTML` anywhere in `src/features`, `src/components`, `src/app`.
- **Prompts.** The platform's system line, rules and node reference are constants in `src/lib/platforms/n8n.ts`; the DATA/untrusted delimiter lines are unchanged; analysis stays platform-neutral. Goldens in `tests/lib/platforms/goldens` pin byte-identical n8n prompts.

### Findings
- **S5a-1 · low**: `src/app/api/flows/[id]/export/route.ts:30-34`. Owner: backend.
  - **Risk:** the new fail-closed branch (stored platform not live, unknown, or `fileAvailable` false → EXPORT_NOT_VALID, logged by `rule: "platform"`) has no route test. A later refactor (for example a default to n8n) could export a coming-soon platform's flow through the n8n path unnoticed.
  - **Fix:** add `flow-routes.test.ts` cases: a ready flow with `platform: "make"` and one with `"bogus"` → 409 EXPORT_NOT_VALID, no audit row, log contains the flow id and `platform` rule but not the stored value.
- **S5a-2 · low**: `src/lib/jobs/generate.ts:123-128` and `:543`. Owner: backend.
  - **Risk:** the worker's platform guards (non-live `flows.platform` → `end INTERNAL` before any GitHub or model call; `state.platform !== ctx.flow.platform` at persist → `flow.persist_mismatch`) are not tested. Regressions would let a job build for a platform the route refused, or persist a file under the wrong platform.
  - **Fix:** in `tests/lib/jobs`, add (a) a flow row with `platform: "make"` → outcome `end INTERNAL`, `flow.platform_unavailable` logged with ids only, zero GitHub and model calls; (b) a persist step whose flow row platform differs from the state → `end INTERNAL` and no flow update.

### Result
High 0, medium 0, low 2 (S5a-1, S5a-2). `npm audit` shows only the accepted `cross-spawn` advisory (D-89). Phase 5a release is **not blocked** on security.
