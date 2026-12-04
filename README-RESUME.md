# README-RESUME — where Flow Motion stopped (2026-12-05)

Open this file first in a new Claude Code session, then paste the prompt at the bottom.

## Where we are (2026-12-05) — START HERE NEXT SESSION

**Paused at 57% weekly usage (owner pause line is 60%).** Resume after the weekly reset.

**Done 2026-12-04/05:**
- **Phase 4 test engine** (sample data from the app's field names, safe simulator for 32 nodes, S1/S3 checks, simulate step with feedback, Valid / Simulated, Test tab, result in Review before export); security fixes (5 s shared budget, size caps); confident Simulated wording (D-116).
- **Phase 4b** n8n-style canvas with service logos (simple-icons 16.38.0) and the visible test replay (nodes light up, pulse on edges, controls).
- **Phase 5a platforms:** analysis is platform-neutral; each recommendation shows "Builds in" (compatibility by our code); **Generate opens a platform pop-up** (D-126); **one active flow per platform per recommendation** (D-131); platform registry with n8n byte-identical; Make / Activepieces / Zapier shown as "Coming soon" (D-125). Reviews 0 high; mediums fixed. Owner ran both migrations (20261205000000, 20261205010000) and saw the pop-up.
- Requirement D-132: every platform's export uses that platform's current official building blocks and must pass a real import-and-run test before it goes live.

**NEXT:**
1. **Monday: Docker.** Owner installs Docker Desktop (Mac, Apple chip). Run `npm run test:n8n-import`. Then **B10**: check the newest n8n release, regenerate the catalog, re-run the import test (stop and report if a node version/setting changes). Add the dev-only import-and-RUN check in a private test n8n (OQ-53 treated as yes; never user-facing).
2. **Platforms, one at a time (owner on Claude Max; ~7-12% weekly each):** **Activepieces** first (open source, Docker-testable, proves the plug-in structure), then **Make** (owner needs a free Make account for import tests), then **Zapier as a guided build** (free Zapier account). Each follows the P6 checklist in contract section 11 Phase 5a. Ask the owner for /usage before each.
3. Later: Flow updates (versions, Check for updates, notifications), live site (worker deploy + API key), pricing.

**Workflow reminder:** OpenCode first for UI; its free quota has been exhausted most days, so the Claude frontend agent finishes (owner rule). Connecting OpenCode to a paid OpenRouter model would make it reliable.
**Small open items:** S4R-1 (rare simulate/persist timing), OQ-48 (platform order wording), OQ-52; cross-spawn override on/after 2026-12-12 (D-89); landing L3 sections.

## Where we were (2026-12-03)

**Done 2026-12-03:**
- BUG-1 fixed (owner's live n8n test: webhook payload must be `$json.body.…`), rule F13, D-91.
- Owner topics from `things-to-talk-about.md` decided → `FEATURE-PROPOSAL.md` "FINAL ROADMAP" (order below).
- **Phase 3d built** (detected services, prefer existing services in prompts, Ready / Needs setup computed by our code, 11 setup guides, "Setup guide" tab and checklist in "Review before export"). Code review 0 high/medium; security review medium S3d-1 fixed (minimatch 11.0.8, ws 8.23.0 pins, D-100); lows S3d-2, R3d-9, R3d-10 fixed. Owner checked the setup guides: "looks good".
- Still running at end of day: **OpenCode OC-17** (R3d-1..R3d-8 UI polish). Next session: check its diff (only listed files), run checks, commit, mark Phase 3d complete in status.md.

**How we work (setup):**
- Claude Code (coordinator) runs subagents: architect (docs) → backend (Claude) + **OpenCode for all UI tasks** (owner wants OpenCode to save Claude usage) → code-reviewer + security-reviewer → fixes → commit. Owner pushes, or asks Claude to push.
- OpenCode: `export PATH="$HOME/.opencode/bin:$PATH"`, task written on `docs/opencode-tasks.md` (status `assigned`, exact file list, points to the contract item), run `opencode run --model opencode/deepseek-v4.1-flash-free --title "..." "Do the task marked 'status: assigned' ..."` in the background with output to a log in the scratchpad; then the coordinator checks the diff, runs checks, writes the review note, commits. The free model sometimes hits "Free usage limit reached"; if so, check its partial work or give the task to the Claude frontend agent.
- Deno is installed at `~/.deno/bin` for `npm run check:worker-deno`.
- Rules: no Artifacts/Docs/cloud/remote sessions or anything visible on the account (private project); never open `.env*`; Word files in `documents/` are never committed; new packages must be at least 2 weeks old.

**2026-12-04:** Phase 4 test engine started (architect scoping). Owner decided **multi-platform comes right after the test engine**: platform chosen once (account, per-project override), analysis and all recommendations only for that platform (FEATURE-PROPOSAL.md item 4b). Platform order to confirm (proposed Make → Activepieces → Zapier guided build).

**Monday (owner, 2026-12-05): install Docker Desktop and run the real n8n tests together.** Steps: install Docker Desktop for Mac (Apple chip), start it, then in the repo run `npm run test:n8n-import` (imports our conformance flows into a real n8n in Docker). Then B10: check the newest n8n release, regenerate the catalog, re-run the import test (stop and report if a node version/setting changed). OQ-53 (owner plans to test with Docker → treat as yes for dev/CI only): also add an automatic import-and-RUN check in a private test n8n, never user-facing (`docs/n8n.md` stays NOT READY for users).

**NEXT (in order, FEATURE-PROPOSAL.md "FINAL ROADMAP"):**
1. **Test engine before export (Phase 4, moved earlier).** Proposed to the owner 2026-12-03, waiting for "go": "Run test" on sample data built by our code from the app's real field names; nodes simulated (nothing real sent); ✓/✗ per step with what would be sent; badges Valid / Simulated (all branches covered); failing test feeds back to the AI within the 3-call cap; results stored in `flow_test_runs` (needs a migration). Claude: simulator engine (safe expression evaluator, 32 node fakes, sample-data builder, checks, tests). OpenCode: Run test panel, results UI, badges, results in Review before export. Estimate 500-700k tokens. Start with the architect (contract section 11 Phase 4, docs/testing.md).
2. **Flow updates** (owner decisions in the 2026-12-02 section below): "Check for updates" button on project card/page, in-app notification, "Update flow", versions linked to v1, What changed, new automations suggested; counts against daily cap.
3. **Live site:** deploy the worker to Supabase (Deno check passes), add an Anthropic API key with a spend limit (owner's Claude subscription cannot power the product).
4. **Pricing** (NOT READY until owner says): free trial, Plus, Pro, PRs later as opt-in.

**Owner to-dos:** click through one setup guide in real n8n and report wrong button/field names (OQ-42); re-test a webhook flow in n8n to confirm BUG-1; push when ready.
**Small open items:** cross-spawn `overrides` pin on/after 2026-12-12 (D-89); landing L3 sections (story as animated SVG, bento, final CTA); OQ-43 wording "New service: Slack" accepted unless owner objects.

## Where we were (2026-12-02)

**Done since 2026-11-28:** Phase 3b (generation + export, reviews 0 high/medium, fixes done), Flows page (D-61), Phase 3c (categories, size, "How it works", flow explanation panel, "Review before export" with reads/replies/public-webhook notice; reviews and re-checks 0 high/medium), signal map, collapsible sidebar + FlowMark, landing: 3D tried and dropped (D-90), original hero restored with smoother animation, scroll lag fixed, 3D packages removed. cross-spawn advisory accepted until 2026-12-12 (D-89).

**Open small items:** S3cR-1 (model-text regex slow on long space runs, backend low); cross-spawn `overrides` pin on/after 2026-12-12; landing L3 (story section as animated SVG, bento, final CTA) not built; worker deploy to Supabase + Anthropic key (live site Analyze/Generate) not done.

**NEXT TOPIC (owner, 2026-12-01/02): "Flow updates" — keep generated flows in sync when the repo changes.** Owner decisions:
1. When a push changes a flow's source files, the user gets an **in-app notification** that an automation they generated has an update, and the recommendation card / flow shows an **"Update flow"** action (instead of, or next to, "Generate flow"). No email for now.
2. An update **counts against the daily flow limit** (same work as generating).
3. **Suggest new automations** when new features appear in the code — **yes, but connected**: updates and related new suggestions must stay linked to the original flow as **versions** (v1, v2, …), so the first exported version is never wrecked or orphaned and stays downloadable.
4. Notifications in-app only (answered with 1).
Coordinator proposal already agreed in outline: push webhook marks affected flows "Update available" with the changed file and time; "Update flow" regenerates using the previous version as context so unchanged parts stay stable; "What changed" view (added/removed/changed nodes on the canvas + plain-language summary built by our code); version history with commit SHA; a "Check for updates" button for localhost (GitHub webhooks cannot reach it); direct push into the user's n8n stays NOT READY (`n8n.md`). Estimate 500-700k tokens (7-10% weekly), UI parts can go to OpenCode.
**Next step:** run the architect to scope this phase (data model for flow versions and update status, notification model, contract, design copy), then backend + OpenCode UI, then reviews.

**Pricing (planning only, `subscription.md` is NOT READY):** subscription, no one-time payment. Draft tiers: Free (1 repo, 3 flows/month), Pro $19-29/month (5 repos, 50 flows, automatic change detection + flow updates, version history), Team/Agency $79-99/month (20+ repos, seats), bring-your-own-AI-key discount 30-40%, yearly = 2 months free. Flow updates are the reason to keep paying monthly.

## Where we are

| Phase | State |
|---|---|
| 0, 1, 1.1 | done, committed, pushed |
| 2 Analysis, 2b OpenRouter dev provider, 2c AI failure handling, 2d close-out | done, committed, pushed (`6834f5f`) |
| 3 scope (split into 3a and 3b, D-37..D-42) | committed `172ac20` |
| 1.2 GitHub account isolation + account menu fix | done 2026-11-27 (`0c7d0b6`, `5ea5424`); migration applied; owner can analyze again |
| **3a Flow engine and flow UI** | **built and reviewed (checkpoint `64f5863`); review fixes PLANNED (D-46..D-53), not built** |
| 3b Generation job, API, wiring | not started; next after the 3a fixes |
| 2e Own AI key | approved; after 3b (D-46) |
| 4 Simulation, 5 Hardening | not started |
| Subscription, user-facing n8n testing | NOT READY, do not build |

Last check run (2026-11-25, on the checkpoint tree): typecheck, lint, build pass; tests 1514 passed, 83 skipped (RLS suite, needs a database).

First live end-to-end analysis with AI passed on 2026-11-25 (OpenRouter paid model `particle-ai/particle-1`, about $0.01 per analysis). Free OpenRouter models were unreliable (upstream 429s, models removed).

## Phase 3a review results (2026-11-25)

Both reviews are complete: `docs/review.md` section "Phase 3a — Flow engine and flow UI (code review 2026-11-25)" and `docs/security-review.md` section "Phase 3a (2026-11-25) — flow engine and flow UI". Nothing from them is fixed yet.

| Id | Severity | Owner | Problem |
|---|---|---|---|
| R3a-1 | high | frontend | Mouse clicks on canvas nodes cannot open the inspector in a real browser (React Flow sets `pointer-events: none` on read-only node wrappers; tests miss it). Fix, then check in a real browser. |
| R3a-2 | medium | backend | A FlowSpec can pass F9 and its export then fail validator rule 7 (for example a postgres column named `password` with a long literal). The two scan renderings must treat name/value pairs the same way. |
| S3a-1 | medium | backend, architect for `security.md` section 2 | Phase 2 scanner gap, not new in 3a: misses `Authorization: "Bearer ..."`, `"Basic ..."`, `https://user:pass@host`, `?api_key=...`. Must be fixed before 3b generation sends source for real users. |
| S3a-2 | low | backend | Renamed-key scan can hide a planted key when an object has both `from` and `currentKey`, or a `__proto__` key. Fix before the export route ships (3b). |
| S3a-3 | low | architect, then backend | Validator accepts raw `executeQuery` SQL, `deleteTable`, literal `toEmail`/`bccEmail`, an HTTP proxy option; `assertExportSafe` accepts a `code` node. Decide when reconfirming 3b. |
| S3a-9 | low | backend, owner | The `npx` fallback in `scripts/n8n-import-test.mjs` runs n8n install scripts on the developer machine; prefer the Docker path. |
| R3a-3..R3a-10, S3a-4..S3a-8 | low | mostly backend; R3a-7 frontend; R3a-10 architect | See the two review sections. R3a-10: record the accepted backend deviations in the docs. |

The code reviewer accepted every backend deviation listed in `docs/requests.md` (one with the R3a-2 change). OQ-27..OQ-30 do not block 3a; OQ-29 and OQ-30 should be settled before 3b ships real exports.

## Next steps, in order

**Build order (D-46, 2026-11-27):** Phase 3a review fixes → Phase 3b → Phase 2e own AI key. Everything deferred or not built is listed in `BACKLOG.md`.

## Where we were (2026-11-28)
- **Done today:** landing motion identity (`2cbc9cf`), OpenCode set up as a worker (`6a91133`; tasks OC-1..OC-3 accepted, then its free quota ran out), Phase 3a review fixes (frontend by OpenCode, backend by Claude, three review rounds), Phase 3b UI OC-4..OC-7 behind the gate (`300d032`). **Phase 3a is complete.**
- **Next:** Phase 3b backend items 1-9 (contract section 11 "Phase 3b"), Claude backend + code and security review; the owner applies `supabase/migrations/20261126000000_phase3_flows.sql` when it exists; then OC-8 opens the Generate gate; then the owner's first real-browser check (Generate a flow, click canvas nodes, export). Estimated 12-18% of weekly usage.
- **OpenCode:** free quota exhausted on 2026-11-28. To reuse it: wait for the reset, connect OpenRouter (`opencode auth login`), or OpenCode Go. Board: `docs/opencode-tasks.md`.
- **Weekly usage** was 42% at the start of this round (2026-11-28); ask the owner before the 3b backend.

## Brand identity and landing interactivity (owner, 2026-11-27) — BUILT 2026-11-28 (owner browser check pending)

**What the owner wants:** visitors must *feel* the brand name **Flow Motion** — motion and flow — while scrolling. The first landing build (vercel.com look, Flow Motion colours, Lenis smooth scrolling, Motion scroll animations) was judged "just scroll to the bottom, not that interactive". The owner approved this concept:

- **The page itself is a flow:** one continuous coral flow line, like an n8n connection, starts at the hero and **draws itself as you scroll**, connecting every section the way edges connect nodes. Scrolling drives the flow.
- **Each section is a node:** when the line reaches a section, a small node connects with a pulse and the content settles into place. The page reads as a workflow running top to bottom.
- **Data moves along the edges:** small dots travel along the line like data passing through a workflow — the "motion" half of the brand, subtle and always alive.
- **Hero:** scattered nodes **assemble into a connected flow** as scrolling starts, with gentle mouse parallax and depth.
- **Wordmark:** "Flow" and "Motion" joined by a line that draws on load.
- **How it works:** repo files flow into the scanner, become recommendation cards, and the cards become a node graph, all tied to scroll position and fully reversible when scrolling up.
- **Headlines** reveal word by word; the **main call to action** has a subtle magnetic pull toward the cursor.
- Stays within the Vercel discipline: precise, fast, coral on black, no flashy effects. Phones get a lighter version; "reduce motion" users get calm fades. No Three.js, no new dependency (Motion and Lenis are already installed).

**State when we stopped (2026-11-27 night):**
1. Landing redesign v1 is built and reviewed: **0 high, 1 medium, 11 low** (`docs/review.md` "Landing redesign (code review 2026-11-27)"). It was saved as a **checkpoint commit** (title contains `checkpoint`). **First job tomorrow:** frontend fixes **RL-1** (medium: how-it-works renders stacked on the server and sticky after hydration, so the page height jumps and `/#faq` / `/#security` links can land in the wrong place, especially in Safari) and the cheap lows (RL-2 panels blink after hydration, RL-3 hero frame tilts away after load, RL-4 security `lg:sticky` blocked by `overflow-hidden`, RL-5 unlayered `.fm-*` classes, RL-6 preview labels not in copy.ts, RL-7 import cycle, RL-8 sizes vs design.md, RL-9 sample graph, RL-10 test tying "32 nodes" to the allow list, RL-12 root metadata still says flows are simulated); RL-11 goes to the architect. Fold these into the motion identity build so the frontend touches each file once.
2. The **motion identity spec is written** (D-57): `docs/design.md` "Landing motion identity" and `docs/contract.md` section 11 "Landing motion identity", items M1-M11, frontend only, no new dependency. Architect defaults the owner may change: the flow line runs in the left gutter (never over text) from a handle under the hero frame; 4 data dots on desktop at 160 px/s, 2 on phones at 120 px/s; hero node assembly only from 1280 px wide; no word reveal on the hero headline or Plans; the scroll-linked story replaces the sticky crossfade on desktop only; landing header and footer get their own wordmark (the app and login wordmark is unchanged).
3. **Next:** frontend builds M1..Mn on top of v1 → code review → commit `feat(landing): motion identity ...` → the owner scrolls through it with `npm run dev` (not `npm run start`, which needs deployment settings). Estimated 6-10% of weekly usage.
4. After the landing: the owner decides between the Phase 3a review fixes → 3b generation, or the working own-AI-key backend (only on the owner's word).

**Progress 2026-11-27 night:** Integrations UI preview DONE (`89fe97c`). Landing redesign IN PROGRESS: direction approved (LANDING-DESIGN.md) plus Lenis smooth scrolling and Motion (renamed Framer Motion, already installed) scroll animations; architect writing the scope, then backend installs the pinned `lenis`, frontend builds, code review, commit `feat(landing): ...`.

**Owner's plan for 2026-11-27 night (supersedes the order below for now):** (1) finish the Integrations page **UI preview** (Phase 2e-ui, D-54; frontend build running, then a quick code review, commit `feat(phase-2e): integrations page UI preview`), then (2) **landing page redesign**: Vercel look with Flow Motion colours (BACKLOG.md); first write the design direction and show the owner before building. (3) The **working** own-AI-key backend (full Phase 2e) is built **only when the owner says so**. Phase 3a fixes and 3b stay queued after that.

**Start here next session (stopped 2026-11-27 at owner's request, weekly usage about 37% before planning):** the Phase 3a fix plan is written in `docs/contract.md` section 11 "Phase 3a review fixes" (backend items 1-11, frontend items 1-3; D-46..D-53). Launch backend and frontend in parallel on it, then code-reviewer and security-reviewer, fix until no high or medium, commit `fix(phase-3a): ...`, mark 3a done. Estimated cost: 3a fixes about 10-15% of weekly usage; 3b about 18-25%. Ask the owner for /usage first.


1. ~~Architect rulings~~ done 2026-11-27 (D-46..D-53).
2. **Backend and frontend in parallel:** frontend fixes R3a-1 and R3a-7; backend fixes R3a-2, S3a-1, S3a-2 and the backend lows.
3. **Re-review** (code-reviewer and security-reviewer) until no high or medium remain. Then commit `fix(phase-3a): ...` and mark Phase 3a done in `docs/status.md`.
4. **Phase 3b:** architect reconfirms scope, then backend and frontend in parallel, then both reviewers. The owner applies `20261126000000_phase3_flows.sql` in the Supabase SQL Editor when it exists. Remove the Generate gate (`isGenerateApiReady()`).
5. After 3b: the owner looks at a real flow in the browser (the canvas has only been tested by code) and runs `npm run test:n8n-import` once by hand (the script has never been executed; exports say "not yet verified" until it passes).
6. Ask the owner before Phase 4.

## Owner decisions still open

- `FEATURE-PROPOSAL.md`: which pre-launch features (dashboard, own AI key, auto re-analysis, flow library, shareable report, list fixes).
- `RETRY-AI-ONLY.md`: build now, later, or not.
- Phase 3 defaults the architect applied (OQ-23..OQ-26): per-card Generate, generation re-reads up to 12 source files, hand-run import check, conservative node operations. The owner has not objected.
- Infrastructure (staging database, CI, monitoring, backups, deployment steps) is deliberately deferred until all phases are built and tested.

## Owner actions still pending

- All migrations up to `20261114120000` are applied on the hosted Supabase project.
- `.env.local` holds the OpenRouter settings (`ANALYSIS_PROVIDER`, `ANALYSIS_MODEL`, `OPENROUTER_API_KEY`, `APP_URL`). See `README-OPENROUTER.md`. A backup `.env.local.bak-2026-11-22` exists (git-ignored) and can be deleted.
- Before launch (checklist in `docs/status.md`): Supabase "Confirm email" with custom SMTP; deploy the worker Edge Function once (OQ-16) and confirm Vault `worker_token` equals `WORKER_TOKEN`; run the RLS suite against a database (S11-2, R1-8); OQ-5 (n8n licence), OQ-12 (AI data retention), OQ-20, OQ-22.

## Rules for the next session

- **Usage:** ask the owner for the weekly `/usage` number ("Current week, all models") before each large step; pause at 60% unless the owner says to continue. Claude cannot see the number.
- **No Artifacts, no Claude Docs, no cloud sessions.**
- **Never open `.env*` files** except `.env.example`.
- **macOS now.** Ignore Windows-only notes in older docs.
- **Commit after each phase; the owner pushes.** Commit names follow Conventional Commits with the phase as scope: `feat(phase-3a): ...`, `fix(phase-3a): ...`, `docs: ...`, `test: ...`, `chore: ...`; add `checkpoint` when a phase is saved before its review findings are resolved; the body lists Added / Fixed / Open.
- **Migrations are append-only (D-19);** the owner applies them in the SQL Editor.
- Follow `CLAUDE.md`: architect first, backend and frontend in parallel, then reviewers, fix findings, update `docs/status.md`, commit.

## Where to read more

`CLAUDE.md`, `AGENTS.md` · `docs/contract.md` (section 11 has every phase) · `docs/status.md` · `docs/decisions.md` (D-1 to D-42) · `docs/open-questions.md` · `docs/requests.md` · `docs/review.md`, `docs/security-review.md` · `last-session.md` (history up to 2026-11-13).

## Prompt to paste in the next session

```
Read README-RESUME.md, CLAUDE.md, AGENTS.md, docs/status.md, and the Phase 3a sections of
docs/review.md and docs/security-review.md. Then continue from "Next steps" (the Phase 3a review fixes come first).
Ask me for my /usage weekly number before starting anything large.
```
