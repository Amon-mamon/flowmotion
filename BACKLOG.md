# BACKLOG — everything deferred, left out, or not built yet

Single list for "what is still not built?". Update it whenever something is deferred or finished. Phase plans live in `docs/contract.md` section 11; progress in `docs/status.md`; open owner questions in `docs/open-questions.md`.

Last updated: 2026-12-02 (after Phase 3c and landing hero restore).

## Planned and approved (build order)
- **Now:** Phase 4 test engine (being scoped 2026-12-04). **Then: multi-platform** (owner 2026-12-04): platform chosen once (account, per-project override), analysis + recommendations only for the chosen platform, platforms added one at a time (proposed Make → Activepieces → Zapier guided build; owner to confirm). See FEATURE-PROPOSAL.md item 4b.
0. **Flow updates (next, owner 2026-12-02):** in-app notification + "Update flow" when a push changes a flow's source files; updates are versions of the same flow (v1 stays downloadable); updates count against the daily cap; new automations suggested on push, linked to existing flows. Details in README-RESUME.md "NEXT TOPIC". Then landing L3, worker deploy, Phase 4.
1. ~~Phase 1.2: GitHub account isolation~~ done 2026-11-27 (D-43..D-45). Owner and teammate must each click "Refresh repository access" once.
2. ~~Phase 3a review fixes~~ done 2026-11-28; Phase 3a complete, 3b security gate passed. Open low: R3aR-3 (architect records the backend deviations in security.md / testing.md).
3. ~~Phase 3b: flow generation~~ done 2026-11-27 (`7a0104a` backend, `4a1dc00` OC-8 gate open; owner applied the migration and saw nodes generate in the browser). Code and security reviews: 0 high, 0 medium. 12 lows carried (see Small known items). OC-9 (remove landing "Coming soon") on the owner's word.
4. **Phase 2e: own AI key** — UI preview being built 2026-11-27 (D-54); the working backend waits for the owner's go-ahead. (Integrations page, OpenRouter + Anthropic, any model, free and paid). Approved 2026-11-27; moved after 3b by D-46 (generation reuses the same provider switch, so per-user keys change one place for both). Details in `FEATURE-PROPOSAL.md`.
5. **Phase 4: simulation** (mock-data test runs).
6. **Phase 5: hardening** (full security review, rate limits, audit log, MFA, accessibility).

## Deferred by the owner (ask before building)
- **Landing page redesign — BUILT 2026-11-28** (v1 + motion identity; RL and RM review findings fixed; owner browser check and optional Lighthouse run pending; RL-11 meta description and hero sample values still to be added to design.md by the architect). Owner approved LANDING-DESIGN.md and added: Lenis for smooth, delayed-feel scrolling (new dependency `lenis`) and Motion (the renamed Framer Motion, already installed as `motion`) for scroll animations; "make the landing page modern so it attracts users". Defaults accepted: headline "Turn your repository into working n8n automations.", generation shown with a "Coming soon" tag, simulation off the page. Original note: (owner 2026-11-27: current page "too basic for a modern and solid app that scales"). **Direction chosen 2026-11-27: vercel.com's look (minimal, sharp type, generous space, thin grid lines and borders, crisp product previews, restrained precise motion) with Flow Motion's own colours (existing dark theme and coral-red accent from docs/design.md).** Plan: write this direction as a design system (design-system skill) → rebuild with scroll-driven 3D storytelling, animated product previews, social proof, strong CTA, mobile and reduced-motion friendly → review. Real 3D with Three.js needs owner approval of a new dependency (OQ-1). Suggested timing: before launch, after 3b so it can show real generated flows. Estimate 8-15% weekly usage.
- **Direct OpenAI connector** for own AI key (OpenRouter already reaches OpenAI models). Owner: "OpenRouter + Anthropic first", 2026-11-27.
- **Other AI providers** (Google Gemini direct, Mistral direct, and so on).
- **Retry AI only** (`RETRY-AI-ONLY.md`): build now, later, or not.
- **Pre-launch features** in `FEATURE-PROPOSAL.md` not yet picked: real dashboard, auto re-analysis on push and notifications, security center, flow library, setup checklist per flow, shareable report, recommendation-list fixes (top 5 first, filters, confidence as words).
- **Infrastructure** (decide after all phases are built and tested): deployment steps, staging vs production Supabase, CI, monitoring and alerts, backups and recovery, custom domain, email sending.
- **Teammate / remote testing:** the dev server only works on `localhost` (Origin check, OpenRouter guard, GitHub and Supabase redirects). A staging deployment is the proper way; part of infrastructure.

## NOT READY (do not build until the owner says so)
- Subscription, plans, billing, credits (`docs/subscription.md`). Includes pricing for built-in AI vs own key.
- User-facing live testing in n8n and pushing flows into a user's n8n (`docs/n8n.md`).
- Team workspaces and seats (tied to billing).

## Before launch (checklist in `docs/status.md`)
- Supabase "Confirm email" on with custom SMTP.
- Deploy the worker Edge Function once and run one analysis through it (OQ-16); confirm Vault `worker_token` equals `WORKER_TOKEN`.
- Run the RLS test suite against a real database (S11-2, R1-8).
- Run `npm run test:n8n-import` once so exports stop saying "not yet verified" (after Phase 3b).
- Look at a real flow in the browser (canvas only tested by code so far).
- Owner questions: OQ-5 (n8n licence), OQ-12 (AI data retention), OQ-20, OQ-22, OQ-27..OQ-30.
- Before real users: no `ANALYSIS_PROVIDER=openrouter` or `OPENROUTER_API_KEY` on Vercel or worker secrets (system key).

## Small known items
- **cross-spawn advisory (S3c-2, GHSA-ghv9-86vm-4v8m, Windows-only, dev tools only):** pin `"overrides": { "cross-spawn": "7.1.0" }` on or after 2026-12-12 (7.1.0 was published 2026-11-28; packages must be at least 2 weeks old). Accepted until then: not exploitable on macOS, Linux or Vercel.
- ~~Phase 3b lows~~ fixed 2026-11-28 (`9022541` + follow-up): S3b-1..5, R3b-1..7, R3bR-1/2, S3bR-1; re-checks 0 high, 0 medium. Left: R3b-6 run `npm run check:worker-deno` with Deno before deploying the worker. Rare residual: if the cleanup delete fails after a cap refusal, that request's flows stay `generating` with no job and block a new generation for that recommendation (needs a DB error; fix later with an expiry for job-less generating flows).
- Phase 2e-ui lows carried to the full Phase 2e (owner's go needed): R2eu-3 three model validation messages not yet in design.md; R2eu-5 pin the `keyHint` format in the contract.
- Phase 3a carried lows (D-53): R3a-4 catalog generator ignores per-version display rules (documented in node-catalog.md); a test near the R3a-6 size limit; pinned integrity hash for the n8n package and a pinned Docker image for the import test (rest of S3a-9); informational: forbid `toString`/`valueOf` names, cap node input/output counts at 16, every-minute schedules.
- Owner may override two Phase 3a defaults: D-52 generated flows cannot send computed data back to the webhook caller (literal replies only); D-51 custom HTTP header names cannot contain hyphens (so no `Content-Type`).
- **Releasing a GitHub account (found in live testing 2026-11-27):** uninstalling the App on GitHub only reaches Flow Motion through a webhook, which never arrives on `localhost`, and Settings "Disconnect" removes one installation at a time. A Flow Motion account that once linked another person's GitHub (two GitHub sessions in one browser) kept holding it, so the real owner got `github_in_use` and the other account got `github_account_mismatch`. Fixed by hand with SQL. Needed: a "Disconnect GitHub completely" action that deletes all of the user's installation rows, and a clearer error that says which action releases the account.
- Phase 1.2 lows (next backend round): R12-1 / S12-3 run the RLS suite against a real database so the new link-function SQL actually executes, plus a concurrent two-account link test; R12-2 align the test fake with the SQL function; R12-3 / S12-2 the analysis worker does not re-check repo access or account type at run time; S12-1 push events still update projects on not-yet-refreshed old installation rows; R12-4 status.md typo.
- Billed model calls cut off mid-generation may skip a `usage_events` row (S2d-2); revisit with billing.
- The `.env.local.bak-2026-11-22` backup can be deleted.
