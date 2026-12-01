> **NOT READY (do not build or stub):** `docs/subscription.md` (plans, billing, credits) and `docs/n8n.md` (live testing in real n8n). Both are planned for later. Everything else in this file applies now.

# Node catalog — allowed n8n nodes

Flow Motion may only use node types listed here. The catalog exists so exports always match what n8n expects.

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
- Upgrading n8n: bump the pin, regenerate, fix any profile the consistency test flags, run the compiler/validator/simulator tests, and re-run the dev import test (`n8n.md`, D-9); exports are "unverified import" until it passes for the new pin. Never upgrade silently.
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

## Per-node simulation support
Each node profile has `simulation: "full" | "stubbed"`, `inputs` (count, 2 for `merge`, else 1, 0 for triggers), `outputs` (count, 2 for `if`, N for `switch`, 2 for `splitInBatches`, 0 for `stopAndError`, else 1), and a default fixture for `stubbed` nodes. Tier 1 is `full`. Tier 2 is `stubbed` (returns mock data, never calls out). Every listed node is simulatable and the validator rejects expressions outside the supported subset, so every Valid flow can run in the simulator (`testing.md`).
