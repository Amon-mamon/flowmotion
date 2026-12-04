> **NOT READY (do not build or stub):** `docs/subscription.md` (plans, billing, credits) and `docs/n8n.md` (live testing in real n8n). Both are planned for later. Everything else in this file applies now.

# Node catalog — allowed n8n nodes

Flow Motion may only use node types listed here. The catalog exists so exports always match what n8n expects.

**Platforms (Phase 5a, D-121).** These 32 types are also the **FlowSpec step vocabulary** shared by every automation platform (the names keep their `n8n-nodes-base.` prefix; stored specs never change). The n8n platform's step catalog is all 32. A later platform (Make, Activepieces, Zapier; not built) declares the subset it can build in its registry entry (`contract.md` section 11 "Phase 5a" P2) and maps each of those steps to its own modules in its own compiler; it never adds a step type outside this list without an architect change here. Drafts and FlowSpecs are checked against the chosen platform's subset (P3, P4); for n8n that is exactly this list, so nothing below changes.

## How the catalog is built
Three layers, each checked against the others by a test (Phase 3a, D-38; `contract.md` section 11):
1. **This file** (architect): the two type tables below are the human list of allowed nodes, and "FlowSpec parameters" is the contract for what each node may contain.
2. **`src/lib/n8n-catalog/allowlist.ts`** (backend, hand-written from the tables): the code allowlist. **No flow, draft, FlowSpec, or export may contain a node type outside it**; this is enforced three times: recommendation drafts (dropped), FlowSpec rule `F2`, validator rule 4.
3. **`src/lib/n8n-catalog/catalog.generated.json`** (generated, **never hand-edited**): `scripts/generate-node-catalog.mjs` (`npm run catalog:generate`) installs the pinned `n8n-nodes-base` into a temporary directory outside the repo and writes, for every allowlisted type at its default version: `typeVersion`, `displayName`, input and output counts, n8n credential type names, and the parameter definitions (name, type, option values, children). It fails if an allowlisted type is missing from the pinned package. `n8n-nodes-base` is never a dependency in `package.json` and is never imported by the app (OQ-5): the committed JSON is the only artifact used at runtime.

- **Pin:** `src/lib/n8n-catalog/version.ts` holds `N8N_VERSION` (the stable `n8n` release current when Phase 3a starts, OQ-7), `NODES_BASE_VERSION` (the `n8n-nodes-base` version that release depends on), and `CATALOG_VERSION` (`"<N8N_VERSION>+fm<n>"`, `n` bumped on any profile change). **Current (D-47):** `2.49.5` / `2.49.5` / `2.49.5+fm2` (fm2 from the Phase 3a review fixes). Every node uses the latest `typeVersion` in the pinned package (for example webhook 2.2).
- **Generated shape (D-47):** catalog `inputs` / `outputs` are `number | "dynamic"`. `"dynamic"` is what the static description holds where n8n computes the count from parameters (webhook and respondToWebhook outputs, switch outputs, merge inputs); the profile and the validator resolve those from parameters (switch: cases plus fallback; merge: `numberInputs`) and use 1 otherwise. The generator reads only the package's static `dist/types/nodes.json` (no package code runs) and merges property definitions that share a name and type.
- **Known limit (R3a-4, D-53, backlog):** the generator merges a node's properties across all of its versions and resources (display rules are dropped), so the catalog lists some parameters that are not valid at the pinned `typeVersion` (notion has both `databaseId` and `dataSourceId`). Validator rule 5 therefore also checks the validator's own parameter table (D-50, `security.md` section 9), and the import test plus one manual open of each golden is what proves the emitted names.
- **Node profiles** (`src/lib/n8n-catalog/profiles/`, hand-written, one per node): the strict Zod schema for the node's FlowSpec params (table below), the function that turns them into n8n parameters for the pinned `typeVersion`, the credential name, input and output counts, and the short reference text shown to the model. Flow Motion deliberately supports **one small, fixed set of operations per node**, not everything n8n offers; that keeps flows checkable and simulatable.
- **Consistency test (build gate):** the tables below, the allowlist, the generated catalog keys, and the profile index must list the same types; each profile's `typeVersion` must equal the catalog's; every n8n parameter name a profile emits must exist in the catalog's definitions for that node.
- Each exported flow records `catalog_version` and `n8n_version`. The UI shows "Compatible with n8n x.y".
- Upgrading n8n: bump the pin, regenerate, fix any profile the consistency test flags, run the compiler/validator/simulator tests, and re-run the dev import test (`n8n.md`, D-9); exports are "unverified import" until it passes for the new pin. Never upgrade silently. **D-132:** this is the n8n instance of the platform plug-in checklist (`contract.md` section 11 "Phase 5a" P6, `testing.md` "Platform conformance"); the refresh to the current n8n release is Phase 5a B10, which stops and reports before changing any profile or golden when a `typeVersion`, a node, or an emitted parameter changes (stored flows are re-validated against the current catalog at export).
- The type names below were checked against n8n's core node reference. The generator is the final authority. If a name differs, backend reports it in `requests.md` and the architect fixes this list.

## Tier 1 — core nodes (no credentials, simulated fully)
| Type (`n8n-nodes-base.`) | Purpose |
|---|---|
| `manualTrigger` | Start by hand |
| `webhook` | HTTP trigger |
| `scheduleTrigger` | Cron or interval trigger |
| `respondToWebhook` | Reply to a webhook caller |
| `if` | Two-way branch (0 = true, 1 = false) |
| `switch` | Multi-way branch |
| `filter` | Keep matching items |
| `set` | Add or edit fields |
| `merge` | Combine branches (two inputs, 0 and 1; FlowSpec edges set `input`) |
| `splitInBatches` | Loop over items in batches |
| `splitOut` | Turn an array field into items |
| `aggregate` | Combine items into one |
| `sort` | Sort items |
| `limit` | Keep first or last N items |
| `removeDuplicates` | Deduplicate |
| `renameKeys` | Rename fields |
| `dateTime` | Date and time operations |
| `wait` | Pause (skipped in simulation) |
| `noOp` | Placeholder or join point |
| `stopAndError` | Fail on purpose with a message |

## Tier 2 — action nodes (need credentials, stubbed in simulation)
| Type (`n8n-nodes-base.`) | Purpose | Credential |
|---|---|---|
| `httpRequest` | Call the user's own API or any HTTP API | optional |
| `emailSend` | Send email over SMTP | SMTP |
| `slack` | Post messages | Slack |
| `discord` | Post messages | Discord |
| `telegram` | Send messages | Telegram |
| `gmail` | Send or read mail | Google |
| `googleSheets` | Read or append rows | Google |
| `notion` | Pages and databases | Notion |
| `airtable` | Records | Airtable |
| `github` | Issues, releases, files | GitHub |
| `postgres` | SQL queries | Postgres |
| `supabase` | Supabase rows | Supabase |

## Excluded in v1 (never generate)
`code`, `executeCommand`, `readWriteFile`, `ssh`, `ftp`, `executeWorkflow` and sub-workflow nodes, `errorTrigger`, `localFileTrigger`, all app trigger nodes (use `webhook` or `scheduleTrigger` instead), AI/LangChain nodes, n8n API nodes, community nodes. Reason: arbitrary code execution, local system access, references to things that do not exist after import, or no reliable way to simulate them.

## Mapping repo features to nodes (guidance for analysis)
- Cron job or scheduled task in code → `scheduleTrigger` then the steps it performs
- Webhook handler (payments, forms, third-party callbacks) → `webhook` plus `respondToWebhook`
- New signup or form submission → `webhook` → `set` → `slack` or `gmail`
- Notification code → `slack`, `discord`, `telegram`, `emailSend`
- Database writes or reports → `postgres` or `supabase` → `googleSheets` or `notion`
- Release or CI events → `webhook` → `github` or `slack`
- Calls to the project's own API → `httpRequest` with a `YOUR_APP_URL` placeholder

## FlowSpec parameters (Phase 3a, D-39)
What the model may put in `params` for each node. Schemas are strict (unknown keys fail). Types `Text`, `Value`, `Placeholder`, `FieldName`, `FieldPath`, `Ident` and the expression subset are defined in `contract.md` section 7 (no `://` in a `Text`, reserved names refused, D-49, D-51). `Condition = { left: Value, op: "equals" | "notEquals" | "contains" | "notContains" | "gt" | "gte" | "lt" | "lte" | "exists" | "notExists" | "isTrue" | "isFalse", right?: Value }` (`right` required except for the last four). `Pair = { name: FieldName, value: Value }`. `LiteralPair = { name: FieldName, value: Text without "{{" | number | boolean }` (D-52). The n8n-side structure each profile emits is the backend's, checked by the consistency test and the import test; accepted n8n-side differences are noted in the table (D-47).

| Node | `params` |
|---|---|
| `manualTrigger`, `noOp` | `{}` |
| `webhook` | `{ path: ^[a-z0-9][a-z0-9-]{0,63}$, method: "GET" \| "POST" \| "PUT" \| "PATCH" \| "DELETE", respond: "immediately" \| "respondNode" }` |
| `scheduleTrigger` | `{ cron: string }` (five space-separated fields of `[0-9*/,-]`, at most 60 chars) |
| `respondToWebhook` | `{ statusCode: integer 200..599, body: LiteralPair[0..20] }` (JSON response; literal values only, D-52 / OQ-29: n8n at the pin takes the body as one JSON text, so a runtime value could break it) |
| `if`, `filter` | `{ conditions: Condition[1..5], combine: "and" \| "or" }` (`if` outputs: 0 true, 1 false) |
| `switch` | `{ value: Value, cases: (string \| number)[1..6] (unique; strings are literal, no `{{`, D-47), fallback: boolean }` (output i = case i; fallback = the last output) |
| `set` | `{ fields: Pair[1..20], keepOtherFields: boolean }` |
| `merge` | `{ mode: "append" }` |
| `splitInBatches` | `{ batchSize: integer 1..100 }` (outputs: 0 done, 1 loop) |
| `splitOut` | `{ field: FieldPath }` |
| `aggregate` | `{ as: FieldName }` (all items into one list field) |
| `sort` | `{ by: { field: FieldPath, order: "asc" \| "desc" }[1..3] }` |
| `limit` | `{ maxItems: integer 1..1000, keep: "first" \| "last" }` |
| `removeDuplicates` | `{ fields: FieldPath[0..10] }` (empty = compare all fields) |
| `renameKeys` | `{ keys: { from: FieldPath, to: FieldName }[1..20] }` |
| `dateTime` | `{ operation: "now", as: FieldName }` or `{ operation: "format", value: Value, format: "yyyy-MM-dd" \| "yyyy-MM-dd HH:mm" \| "iso", as: FieldName }` |
| `wait` | `{ seconds: integer 1..3600 }` |
| `stopAndError` | `{ message: Text (1..200 chars) }` (0 outputs: no edge may leave it, D-47) |
| `httpRequest` | `{ method: "GET" \| "POST" \| "PUT" \| "PATCH" \| "DELETE", baseUrl: Placeholder (name ends in `_URL`), path: Text (starts with `/`), query?: Pair[0..10], headers?: Pair[0..10], jsonBody?: Pair[0..20] }`. Header names stay `FieldName` (no `-`, OQ-28) and are rejected when, lowercased, they equal `host`, `forwarded`, `te`, `connection`, `upgrade`, `expect`, or contain `auth`, `token`, `secret`, `key`, `cookie`, `session`, `password`, `passwd`, `signature` (D-51), or when, lowercased with `_` read as `-`, they start with `x-forwarded`, `x-real-ip`, `x-original`, `x-rewrite`, `x-http-method`, `x-method-override`, `transfer-encoding`, `content-length`, or `proxy-` (D-71): authentication is added in n8n. |
| `emailSend` | `{ from: Placeholder, to: Placeholder, subject: Text, text: Text }` |
| `slack` | `{ channel: Placeholder, text: Text }` (post a message) |
| `discord` | `{ text: Text }` (post through the webhook credential) |
| `telegram` | `{ chatId: Placeholder, text: Text }` |
| `gmail` | `{ to: Placeholder, subject: Text, message: Text }` (send) |
| `googleSheets` | `{ operation: "append", documentId: Placeholder, sheetName: Placeholder, columns: Pair[1..20] }` or `{ operation: "read", documentId: Placeholder, sheetName: Placeholder }` |
| `notion` | `{ databaseId: Placeholder, title: Text }` (create a database page; at the pinned v3 the profile emits it as n8n `dataSourceId`, D-47, unproven until the import test) |
| `airtable` | `{ baseId: Placeholder, table: Placeholder, fields: Pair[1..20] }` (create a record) |
| `github` | `{ owner: Placeholder, repo: Placeholder, title: Text, body: Text }` (create an issue) |
| `postgres`, `supabase` | `{ operation: "insert", table: Ident, columns: { name: Ident, value: Value }[1..20] }` or `{ operation: "select", table: Ident, limit: integer 1..100 }`. Never raw SQL. |

Not offered in v1 (by design): deleting or overwriting data, raw SQL, file operations, reading mail, literal destinations (every address, channel, id, and host is a `YOUR_…` placeholder the user fills in after import).

## Plain-language explanations (Phase 3c, D-75)
Each profile's `explain(params)` returns `{ text, effect, placeholders }` (`contract.md` section 11 "Phase 3c" backend items 5-6). Built by code from the validated FlowSpec params, never by a model; deterministic.

**Rendering helpers (`src/lib/explain/text.ts`):**
- `T(x)` text preview of a `Text` or string `Value`: (1) replace each `{{ … }}` with `{` + summary + `}`: `$json` path → the path without `$json` and the leading dot (`$json.order.id` → `order.id`; `["a b"]` → `a b`, `[0]` → `[0]`, segments joined by `.` except `[n]`); `$node["L"].json` path → `L: path`; a comparison → `left op right` with refs summarized and literals as written; (2) collapse every run of whitespace (including line breaks) to one space and trim; (3) if longer than 80 characters, keep the first 79 and add `…`; (4) wrap in straight double quotes. Numbers and booleans render as written, without quotes.
- `TM(x)` message preview (Phase 3c review fixes, D-81): exactly `T(x)` but cut at 300 characters (first 299 + `…`) instead of 80. Used for the body of a message, issue, or email (marked `TM` in the table).
- `L(list)` field list: names (or `FieldPath`s) joined with ", " and " and " before the last; more than 5 → the first 5, then " and <n> more". Each name or path longer than 60 characters is shortened with `capText(x, 60)` (D-78).
- `refs(node)` and `LF(refs)` (D-81): `refs` = every distinct reference inside a `{{ … }}` in any `Text` or string `Value` of the node's params, summarized as in `T` step 1 without the braces (`order.id`, `Get order: total`; both sides of a comparison count), taken from the **full** text, never the preview, in first-appearance order (params in schema key order, arrays in order). `LF` lists them like `L` but up to 10, then " and <n> more"; each shortened with `capText(x, 60)`.
- **Fields clause** (D-81): every node whose `effect` is not null and is of kind sendsMessages, writesData, or callsExternal appends " It uses the fields <LF(refs)>." to its `text` when `refs` is not empty.
- `capText(s, n)` (D-78): unchanged when `s.length` ≤ n; else the first n − 1 UTF-16 units, minus a final unpaired high surrogate, plus `…`.
- Placeholders render as the bare token (`YOUR_SLACK_CHANNEL`); conditions as `T(left) <op> T(right)` with op words: equals "is", notEquals "is not", contains "contains", notContains "does not contain", gt "is greater than", gte "is at least", lt "is less than", lte "is at most", exists "exists", notExists "does not exist", isTrue "is true", isFalse "is false"; several conditions joined with " and " / " or " per `combine`.
- `describeCron(cron)` (`cron.ts`), first match: `*/N * * * *` → "every N minutes" ("every minute" for N = 1, also for `* * * * *`); `0 */N * * *` → "every N hours"; `0 * * * *` → "every hour"; `M H * * *` → "every day at HH:MM"; `M H * * D` (single D 0-6) → "every <Sunday..Saturday> at HH:MM"; `M H * * 1-5` → "every weekday at HH:MM"; `M H D * *` (single D 1-31) → "on day D of every month at HH:MM"; anything else → "on the schedule `<cron>`" (shown as written, no backticks in the output). `M`, `H` single numbers; HH:MM zero-padded, 24-hour.

**Sentences, effects, and placeholder roles** (`effect` null unless stated; `placeholders` empty unless stated; any `YOUR_…` inside a `Text` gets role "A value used in the text of this step"):

| Node | `text` | `effect` (kind: target) | Placeholder roles |
|---|---|---|---|
| `manualTrigger` | "Starts when you click Execute workflow in n8n." | | |
| `webhook` | "Starts when a service sends a <method> request to this flow's webhook URL (path <path>)." + respond `immediately` " n8n answers at once." / `respondNode` " A later step sends the answer." | | |
| `scheduleTrigger` | "Starts <describeCron>, in your n8n time zone." | | |
| `respondToWebhook` | "Answers the caller with status <statusCode>" + (body non-empty: " and the fields <L(body names)>") + "." | repliesToCaller: "Status <statusCode>" + (body non-empty: " with the fields <L(body names)>") (D-77) | |
| `if` | "Checks whether <conditions>. Matching items go down the true path, the rest down the false path." | | |
| `filter` | "Keeps only items where <conditions> and drops the rest." | | |
| `switch` | "Sends each item down a path by <T(value)>: <L(cases as T)>" + (fallback ? ", or down the fallback path when nothing matches." : ". Items that match no case stop here.") | | |
| `set` | "Sets the fields <L(names)>" + (keepOtherFields ? " and keeps all other fields." : " and drops all other fields.") | | |
| `merge` | "Combines the items from both incoming paths into one list." | | |
| `splitInBatches` | "Works through the items <batchSize> at a time, repeating the loop path until all are done." | | |
| `splitOut` | "Turns each entry of the list field <field> into its own item." | | |
| `aggregate` | "Collects all items into one item with the list field <as>." | | |
| `sort` | "Sorts the items by " + L(each "<field> (ascending)" / "<field> (descending)") + "." | | |
| `limit` | "Keeps only the <first\|last> <maxItems> items." ("item" when 1) | | |
| `removeDuplicates` | fields empty → "Removes items that are exact duplicates." else "Removes items that repeat the same <L(fields)>." | | |
| `renameKeys` | "Renames " + L(each "<from> to <to>") + "." | | |
| `dateTime` | now → "Writes the current date and time into the field <as>."; format → "Formats <T(value)> as <yyyy-MM-dd \| yyyy-MM-dd HH:mm \| an ISO date> into the field <as>." | | |
| `wait` | "Waits <n> seconds before continuing." (when divisible by 60: "<n/60> minutes"; singular for 1) | | |
| `noOp` | "Does nothing; it only joins paths or marks a point in the flow." | | |
| `stopAndError` | "Stops the flow with the error <T(message)>." | | |
| `httpRequest` | "Sends a <method> request to <T(path)> on your API (<baseUrl>)" + (when any of query, headers, jsonBody is non-empty: " with " + the clauses "the query fields <L(query names)>", "the headers <L(header names)>", "a JSON body with the fields <L(jsonBody names)>" (only the non-empty ones, in this order, joined with ", " and " and " before the last)) + "." + fields clause | callsExternal: "<method> <baseUrl><path as T without quotes>" (every method, GET included; never readsData, D-77) | baseUrl: "The base address of your API" |
| `emailSend` | "Sends an email from <from> to <to> with the subject <T(subject)> and the text <TM(text)>." + fields clause | sendsMessages: "Email to <to>" | from: "The sender email address"; to: "The recipient email address" |
| `slack` | "Posts the message <TM(text)> to your Slack channel <channel>." + fields clause | sendsMessages: "Slack channel <channel>" | channel: "The Slack channel to post in" |
| `discord` | "Posts the message <TM(text)> to the channel of your Discord webhook." + fields clause | sendsMessages: "Discord channel of your webhook" | |
| `telegram` | "Sends the message <TM(text)> to your Telegram chat <chatId>." + fields clause | sendsMessages: "Telegram chat <chatId>" | chatId: "The Telegram chat id" |
| `gmail` | "Sends an email from your Gmail account to <to> with the subject <T(subject)> and the message <TM(message)>." + fields clause | sendsMessages: "Gmail to <to>" | to: "The recipient email address" |
| `googleSheets` | append → "Adds a row with the columns <L> to the sheet <sheetName> in your Google spreadsheet <documentId>." + fields clause; read → "Reads the rows of the sheet <sheetName> in your Google spreadsheet <documentId>." | append → writesData: "Google Sheets <documentId> / <sheetName>"; read → readsData: "Google Sheets <documentId> / <sheetName>" (D-77) | documentId: "The id of your Google spreadsheet"; sheetName: "The sheet (tab) name" |
| `notion` | "Creates a page titled <T(title)> in your Notion database <databaseId>." + fields clause | writesData: "Notion database <databaseId>" | databaseId: "The id of your Notion database" |
| `airtable` | "Creates a record with the fields <L> in the table <table> of your Airtable base <baseId>." + fields clause | writesData: "Airtable <baseId> / <table>" | baseId: "The id of your Airtable base"; table: "The Airtable table name" |
| `github` | "Opens an issue titled <T(title)> with the body <TM(body)> in your GitHub repository <owner>/<repo>." + fields clause | writesData: "GitHub issues in <owner>/<repo>" | owner: "The GitHub account or organization"; repo: "The GitHub repository name" |
| `postgres` | insert → "Inserts a row with the columns <L> into the Postgres table <table>." + fields clause; select → "Reads up to <limit> rows from the Postgres table <table>." | insert → writesData: "Postgres table <table>"; select → readsData: "Postgres table <table>" (D-77) | |
| `supabase` | as `postgres` with "Supabase table" | insert → writesData: "Supabase table <table>"; select → readsData: "Supabase table <table>" (D-77) | |

**Reads in v1 (D-77):** the only read operations are `postgres` / `supabase` select and `googleSheets` read. `gmail` only sends, and `notion`, `airtable`, `github` only create. `respondToWebhook` replies with literal values only (D-52), so a reply can never carry rows read earlier in the flow. It is still listed under repliesToCaller so the user sees that the flow answers callers.

**Caps (corrected, D-78):** the sentences are **not** bounded by construction (long `FieldPath`s, five conditions, 20 renamed keys, and the fields clause can exceed 1,000 characters). `explainFlow` applies `capText` to every text (1,000) and effect target (200), and the server parses the result with `flowExplanationSchema` before sending it (`contract.md` section 11 "Phase 3c review fixes" B2). Tests assert the caps on the S3c-3 worst cases and on every conformance node.

## Setup guides (Phase 3d, D-96)
Written by us, never by a model. Code copy lives in `src/lib/setup-guides/content.ts` and `hints.ts` (backend) and must match this section word for word; a change here bumps `SETUP_GUIDES_VERSION`. How sections are assembled: `contract.md` section 11 "Phase 3d" G5. Button and field names are those of n8n 2.x and the providers' consoles as of 2026-12; the owner checks them once (OQ-42). Every step is plain text with no `://`; addresses appear only as links (allowed hosts in G5). `copy` values are shown in mono with a Copy button.

**Display names** (also used in readiness lines): SMTP "Email (SMTP)", Slack "Slack", Discord "Discord", Telegram "Telegram", Google "Google", Notion "Notion", Airtable "Airtable", GitHub "GitHub", Postgres "Postgres", Supabase "Supabase"; with a provider: "<name> via <Resend | SendGrid | Postmark | Supabase>" (for example "Email (SMTP) via Resend", "Postgres via Supabase").

**Section intros** (`<name>` = display name, with provider when set):
- `existing`: "Your app already uses <name>. Reuse its existing settings; no new account needed."
- `extra_setup`: "Your app already uses <name>, but n8n needs its own access. This takes a few extra steps." Overrides: GitHub not detected: "Your code is on GitHub, so you already have an account. n8n needs its own access token, which takes a few extra steps."; Slack detected only through `SLACK_WEBHOOK…`: "Your app posts to Slack through an incoming webhook. This flow needs a Slack app token instead, which takes a few extra steps."; Discord detected only through a bot: "Your app uses a Discord bot. This flow posts through a channel webhook instead, which takes a few extra steps."; Google: "Your app already uses Google. n8n still needs its own Google sign-in, which takes a few extra steps. You can use your app's Google Cloud project."
- `new_service`: "This flow needs <name>, which Flow Motion did not find in your app. Set it up once; n8n then uses it every time the flow runs."

**Shared step templates** (expanded by the builder; `<first>` = the first node label in `usedBy`, `<n8n name>` = the credential name n8n shows, from the table):
- `{open}`: "In n8n, open the <first> node, click Credential to connect with, and choose Create new credential. If n8n asks for a type, pick <n8n name>."
- `{save}`: "Click Save. If n8n reports a problem, check each value again."
- `{save-oauth}`: "Click Save. The credential should now say that your account is connected."
- `{reuse}` (only when `usedBy` has two or more labels): "Pick the same credential on the other nodes that use it: <the other labels joined ", ">."

**Variant choice:** status `existing` → the `existing` variant (or the provider's variant when one exists); `extra_setup` → the `extra` variant when one exists, else `new`; `new_service` → `new`.

| Type | Section title | n8n name | Icon (lucide) | Links (label → URL) |
|---|---|---|---|---|
| `smtp` | Connect Email (SMTP) | SMTP | `Mail` | "n8n: SMTP credentials" → https://docs.n8n.io/integrations/builtin/credentials/sendemail/ ; Resend variant adds "Resend: send with SMTP" → https://resend.com/docs/send-with-smtp ; SendGrid adds "SendGrid: SMTP" → https://www.twilio.com/docs/sendgrid/for-developers/sending-email/integrating-with-the-smtp-api ; Postmark adds "Postmark: SMTP" → https://postmarkapp.com/developer/user-guide/send-email-with-smtp |
| `gmailOAuth2` | Connect Gmail | Gmail OAuth2 API | `Mail` | "n8n: Google OAuth2" → https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service/ ; "Google Cloud API Library" → https://console.cloud.google.com/apis/library |
| `googleSheetsOAuth2Api` | Connect Google Sheets | Google Sheets OAuth2 API | `Sheet` | same two links |
| `slackApi` | Connect Slack | Slack API | `Hash` | "n8n: Slack credentials" → https://docs.n8n.io/integrations/builtin/credentials/slack/ ; "Slack: your apps" → https://api.slack.com/apps |
| `discordWebhookApi` | Connect Discord | Discord Webhook | `MessagesSquare` | "n8n: Discord credentials" → https://docs.n8n.io/integrations/builtin/credentials/discord/ ; "Discord: intro to webhooks" → https://support.discord.com/hc/en-us/articles/228383668 |
| `telegramApi` | Connect Telegram | Telegram API | `Send` | "n8n: Telegram credentials" → https://docs.n8n.io/integrations/builtin/credentials/telegram/ ; "Telegram: BotFather" → https://core.telegram.org/bots/features#botfather ; "Telegram: getUpdates" → https://core.telegram.org/bots/api#getupdates |
| `notionApi` | Connect Notion | Notion API | `NotebookText` | "n8n: Notion credentials" → https://docs.n8n.io/integrations/builtin/credentials/notion/ ; "Notion: create an integration" → https://developers.notion.com/docs/create-a-notion-integration |
| `airtableTokenApi` | Connect Airtable | Airtable Personal Access Token API | `Table2` | "n8n: Airtable credentials" → https://docs.n8n.io/integrations/builtin/credentials/airtable/ ; "Airtable: create a token" → https://airtable.com/create/tokens |
| `githubApi` | Connect GitHub | GitHub API | `CircleDot` | "n8n: GitHub credentials" → https://docs.n8n.io/integrations/builtin/credentials/github/ ; "GitHub: new fine-grained token" → https://github.com/settings/personal-access-tokens/new |
| `postgres` | Connect Postgres | Postgres | `Database` | "n8n: Postgres credentials" → https://docs.n8n.io/integrations/builtin/credentials/postgres/ ; Supabase variant adds "Supabase dashboard" → https://supabase.com/dashboard |
| `supabaseApi` | Connect Supabase | Supabase API | `DatabaseZap` | "n8n: Supabase credentials" → https://docs.n8n.io/integrations/builtin/credentials/supabase/ ; "Supabase: API keys" → https://supabase.com/dashboard/project/_/settings/api-keys |
If an icon name is not exported by the installed `lucide-react`, the frontend uses `PlugIcon` and reports it.

**Steps** (`copy` in brackets):
- **`smtp` new:** 1 "You need an email account that can send over SMTP: your domain's email host or an email sending service. It gives you a host, a port, a user name, and a password." 2 "Make sure the address this flow sends from is allowed by that account. Most services ask you to verify the sender address or domain first." 3 `{open}` 4 "Fill in Host, Port, User, and Password from your email account. Use port 465 with SSL/TLS on, or port 587 with SSL/TLS off." 5 `{save}` 6 `{reuse}`
- **`smtp` existing (no provider):** 1 "Your app already sends email over SMTP. Open the place where your app's settings are kept (for example your hosting provider's environment variables) and find its SMTP host, port, user, and password. The setting names Flow Motion found are listed above." 2 `{open}` 3 "Fill in Host, Port, User, and Password with those values. Use port 465 with SSL/TLS on, or port 587 with SSL/TLS off." 4 `{save}` 5 `{reuse}`
- **`smtp` existing, Resend:** 1 "In Resend, open API Keys and create a key with Sending access for n8n. A separate key is easier to revoke later." 2 `{open}` 3 "Set Host to smtp.resend.com." [`smtp.resend.com`] 4 "Set Port to 465 and turn SSL/TLS on." [`465`] 5 "Set User to resend." [`resend`] 6 "Set Password to the Resend key you just created." 7 `{save}` 8 `{reuse}` 9 "Send from an address on a domain you verified in Resend."
- **`smtp` existing, SendGrid:** 1 "In SendGrid, open Settings, then API Keys, and create a key with Mail Send access for n8n." 2 `{open}` 3 "Set Host to smtp.sendgrid.net." [`smtp.sendgrid.net`] 4 "Set Port to 465 and turn SSL/TLS on." [`465`] 5 "Set User to apikey, exactly as written." [`apikey`] 6 "Set Password to the SendGrid key you just created." 7 `{save}` 8 `{reuse}` 9 "Send from an address or domain you verified in SendGrid under Sender Authentication."
- **`smtp` existing, Postmark:** 1 "In Postmark, open your server, then API Tokens, and copy the Server API token." 2 `{open}` 3 "Set Host to smtp.postmarkapp.com." [`smtp.postmarkapp.com`] 4 "Set Port to 587 and turn SSL/TLS off. The connection is still encrypted (STARTTLS)." [`587`] 5 "Set both User and Password to the Server API token." 6 `{save}` 7 `{reuse}` 8 "Send from an address or domain with a confirmed Sender Signature in Postmark."
- **`gmailOAuth2` new (also used for extra):** 1 "Open the Google Cloud API Library and pick a project (your app's project, or a new one for n8n)." 2 "Search for Gmail API and click Enable." [`Gmail API`] 3 "Open Google Auth Platform (the OAuth consent screen). Enter an app name and your email, choose External as the audience, and add your own Google address under Test users." 4 `{open}` 5 "Copy the OAuth Redirect URL that n8n shows in the credential window." 6 "In Google Cloud, open Clients, create an OAuth client of type Web application, and paste the n8n redirect URL under Authorized redirect URIs. Click Create." 7 "Copy the Client ID and Client Secret from Google into the n8n credential." 8 "Click Sign in with Google, choose your account, and allow access. Google warns that the app is not verified; continue, because it is your own app." 9 `{save-oauth}` 10 `{reuse}` 11 "While your Google app is in Testing, Google asks you to sign in again after 7 days. To avoid this, publish the app in Google Auth Platform."
- **`googleSheetsOAuth2Api` new (also used for extra):** as Gmail with step 2 "Search for Google Sheets API and click Enable. Do the same for Google Drive API, which n8n uses to find your spreadsheets." [`Google Sheets API`]; every other step the same.
- **`slackApi` new:** 1 "Open your Slack apps page, click Create New App, choose From scratch, name it (for example n8n), and pick your workspace." 2 "Open OAuth & Permissions. Under Bot Token Scopes, add chat:write." [`chat:write`] 3 "Click Install to Workspace and allow. Copy the Bot User OAuth Token (it starts with xoxb)." 4 `{open}` 5 "Paste the token into Access Token." 6 `{save}` 7 `{reuse}` 8 "In Slack, open the channel this flow posts to and invite the app: type /invite and pick the app's name."
- **`slackApi` extra:** as new, with step 1 "Open your Slack apps page and pick the app your workspace already uses for its incoming webhook, or click Create New App to make one for n8n."
- **`slackApi` existing:** 1 "Your app already uses a Slack bot. Use the same bot token (the setting names Flow Motion found are listed above), or create a separate token for n8n on your Slack apps page." 2 "Make sure the bot has the chat:write scope (OAuth & Permissions, Bot Token Scopes). If you add it, reinstall the app to your workspace." [`chat:write`] 3 `{open}` 4 "Paste the token into Access Token." 5 `{save}` 6 `{reuse}` 7 "In Slack, open the channel this flow posts to and invite the app: type /invite and pick the app's name."
- **`discordWebhookApi` new (also used for extra):** 1 "In Discord, open the settings of the channel this flow posts to, then Integrations, then Webhooks, and click New Webhook." 2 "Name the webhook (for example n8n) and click Copy Webhook URL." 3 `{open}` 4 "Paste the copied address into Webhook URL." 5 `{save}` 6 `{reuse}`
- **`discordWebhookApi` existing:** 1 "Your app already posts to Discord through a webhook. Use the same webhook address (the setting names Flow Motion found are listed above), or create a new one in the channel's settings under Integrations, Webhooks." 2 `{open}` 3 "Paste the address into Webhook URL." 4 `{save}` 5 `{reuse}`
- **`telegramApi` new:** 1 "In Telegram, open a chat with @BotFather, send /newbot, and follow the steps." [`/newbot`] 2 "Copy the token BotFather sends you. Treat it like a password." 3 `{open}` 4 "Paste the token into Access Token." 5 `{save}` 6 `{reuse}` 7 "Add the bot to the chat or group it should post to, and send one message there." 8 "To find the chat id for the chat value, call the Bot API method getUpdates with your token (see the Telegram link below) and copy the number shown as the chat id. Keep the token private."
- **`telegramApi` existing:** 1 "Your app already uses a Telegram bot. Use the same bot token (the setting names Flow Motion found are listed above), or create a separate bot for n8n with @BotFather." then new steps 3 to 8.
- **`notionApi` new:** 1 "Create an internal integration for your Notion workspace (see the Notion link below) and give it Insert content access." 2 "Copy the Internal Integration Secret." 3 `{open}` 4 "Paste it into Internal Integration Secret." 5 `{save}` 6 `{reuse}` 7 "Open the Notion database this flow writes to, click the ••• menu, choose Connections, and add your integration. Without this the flow cannot see the database." 8 "For the database value, copy the database id: in the database's link, it is the 32-character code before ?v=."
- **`notionApi` existing:** 1 "Your app already uses Notion. Use the same integration secret (the setting names Flow Motion found are listed above), or create a separate integration for n8n." then new steps 3 to 8.
- **`airtableTokenApi` new:** 1 "Open Airtable's token page and click Create token." 2 "Add the scopes data.records:read, data.records:write, and schema.bases:read, and give the token access to the base this flow uses." [`data.records:write`] 3 "Create the token and copy it." 4 `{open}` 5 "Paste it into Access Token." 6 `{save}` 7 `{reuse}` 8 "For the base value, open the base: the id in its address starts with app."
- **`airtableTokenApi` existing:** 1 "Your app already uses Airtable. You can reuse its token if it has the scopes data.records:read, data.records:write, and schema.bases:read and access to this base; otherwise create a separate token for n8n." 2 `{open}` 3 "Paste the token into Access Token." 4 `{save}` 5 `{reuse}` 6 new step 8.
- **`githubApi` new (also used for extra):** 1 "Open GitHub's new fine-grained token page. Under Repository access, choose Only select repositories and pick the repository this flow opens issues in." 2 "Under Permissions, set Issues to Read and write. Click Generate token and copy it." 3 `{open}` 4 "Leave GitHub Server as it is, enter your GitHub user name in User, and paste the token into Access Token." 5 `{save}` 6 `{reuse}`
- **`githubApi` existing:** 1 "Your app already uses a GitHub token. For n8n, a separate fine-grained token with only Issues access to this repository is safer, because you can revoke it on its own." then new steps 1 to 6.
- **`postgres` new:** 1 "You need a Postgres database that n8n can reach over the internet." 2 "Create a database user for n8n that can only use the tables this flow needs." 3 `{open}` 4 "Fill in Host, Database, User, Password, and Port (usually 5432). Turn on SSL if your database requires it; most hosted databases do." [`5432`] 5 `{save}` 6 `{reuse}`
- **`postgres` existing (no provider):** 1 "Your app already uses Postgres. Its connection setting (the names Flow Motion found are listed above) holds everything n8n needs: the user and password come before the @, then the host, the port after the colon (usually 5432), and the database name after the last slash." 2 "For safety, consider a separate database user for n8n that can only use the tables this flow needs." then new steps 3 to 6.
- **`postgres` existing, Supabase:** 1 "Your app uses Supabase, which runs Postgres. In the Supabase dashboard, open your project, click Connect, and use the Session pooler details: host, port, database, and user, plus your database password." 2 `{open}` 3 "Fill in Host, Database, User, Password, and Port from those details, and turn SSL on." 4 `{save}` 5 `{reuse}`
- **`supabaseApi` new:** 1 "Create a Supabase project, or open the project this flow should use." 2 "In the Supabase dashboard, open Project Settings, then API Keys, and copy the service role key (secret key)." 3 "This key skips row level security. Keep it only in n8n: never in a browser, a file, or a chat." 4 `{open}` 5 "Set Host to your project URL and paste the key into Service Role Secret." 6 `{save}` 7 `{reuse}`
- **`supabaseApi` existing:** 1 "Your app already uses Supabase; its project URL is in your settings (the names Flow Motion found are listed above). In the Supabase dashboard, open Project Settings, then API Keys, and copy the service role key (secret key)." then new steps 3 to 7.

**Fixed sections** (titles, intros, steps; icon in brackets):
- `import` [`Download`] title "Import the file into n8n"; intro "Start here. The file holds the whole flow; nothing is connected yet."; steps: 1 "Download the file with Review before export on the Overview tab." 2 "In n8n, create a new workflow, open the … menu at the top right, choose Import from File, and select the file."; link "n8n: import workflows" → https://docs.n8n.io/workflows/export-import/
- `own_api` [`Globe`] title "Connect your app's API"; intro "This flow calls your own app. Nothing new to sign up for, but n8n must be able to reach it."; steps: 1 "Check that your app accepts these requests: <`effects.callsExternal` joined "; ">." (left out when the flow has no outgoing calls, that is `effects.callsExternal` is empty; the next step then becomes step 1) 2 "If your API needs a key, open the HTTP Request node in n8n, set Authentication to Generic Credential Type, choose Header Auth, and create a credential with your API's header name and key."
- `placeholders` [`TextCursorInput`] title "Replace the YOUR_ values"; intro "Each YOUR_ value marks something only you know, such as an address or a channel. Open each node that uses it in n8n and replace the value."; one step per placeholder (G5 item 4).
- `webhook` [`Webhook`] title "Connect the webhook"; intro "Your app or another service starts this flow by calling its webhook URL."; steps: 1 "Open the <webhook node label> node in n8n and copy its Production URL." 2 "Paste it where your app or the other service sends this event, for example a webhook setting in that service's dashboard or a setting in your app. Use the Test URL only while testing." 3 "Unless the flow is meant to be public, set Authentication in the Webhook node to Header Auth and send the same header from your app."
- `schedule` [`Clock`] title "Check the schedule"; intro "This flow starts on its own at set times."; step: 1 "It runs <describeCron(cron)>. In n8n, open the workflow settings and check that the time zone is yours."
- `activate` [`Power`] title "Test it and turn it on"; intro "Run it once with test data before it runs on its own."; steps by trigger: manual → 1 "Click Execute workflow and check that every node shows a green check."; webhook → 1 "Click Execute workflow, then send one test request to the Test URL. Check that every node shows a green check." 2 `{publish}`; schedule → 1 "Click Execute workflow to run it once now. Check that every node shows a green check." 2 `{publish}`. Step 1 gets " Point it at a test channel, address, or table first." appended when the flow sends messages or writes data (the same condition as the checklist warnings, `contract.md` section 8). `{publish}`: "Turn the workflow on with Publish at the top of the editor (older n8n versions use an Active switch). It then runs on its own until you turn it off."

**Placeholder hints by role** (role from the profile's `explain`, "Plain-language explanations" above; the step reads "<role>. <hint> Used by <labels>."):
- "The base address of your API" → "Use the address where your app runs, for example the domain your users open, with no slash at the end."
- "The sender email address" → "An address your email account is allowed to send from."
- "The recipient email address" → "The address that should receive these emails. Use your own while you test."
- "The Slack channel to post in" → "The channel name (for example #alerts) or its channel id. Invite the Slack app to that channel."
- "The Telegram chat id" → "The number of the chat or group; the Telegram section shows how to find it."
- "The id of your Google spreadsheet" → "Open the spreadsheet: the id is the long code in its address between /d/ and /edit."
- "The sheet (tab) name" → "The name of the tab at the bottom of the spreadsheet, for example Sheet1."
- "The id of your Notion database" → "The Notion section shows where to find it."
- "The id of your Airtable base" → "Open the base: the id in its address starts with app."
- "The Airtable table name" → "The table name exactly as Airtable shows it."
- "The GitHub account or organization" → "The user or organization that owns the repository."
- "The GitHub repository name" → "The repository name without the owner."
- "A value used in the text of this step" → "Replace it with the text you want there."
- "A value to fill in" (fallback) → "Replace it with the right value for your setup."
A test asserts every role string in the table above has a hint.

## Per-node simulation support
Each node profile has `inputs` (count, 2 for `merge`, else 1, 0 for triggers) and `outputs` (count, 2 for `if`, N for `switch`, 2 for `splitInBatches`, 0 for `stopAndError`, else 1). Tier 1 is simulated fully; tier 2 is stubbed (records what it would send, write, call, or read, and returns a fake response built by our code; never calls out). Every listed node is simulatable and the validator rejects expressions outside the supported subset, so every Valid flow can run in the simulator. The exact behaviour per node, the fake responses, and the sample data rules are in `testing.md` "Simulator engine" (Phase 4, D-102..D-110); the simulator keeps its own per-type table in `src/lib/simulator/` and reads only `type`, `params`, and edges from the FlowSpec.
