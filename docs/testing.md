> **NOT READY (do not build or stub):** `docs/subscription.md` (plans, billing, credits) and `docs/n8n.md` (live testing in real n8n). Both are planned for later. Everything else in this file applies now.

# Testing — mock-data simulation inside Flow Motion

Goal: show users a flow works before they export it, without calling real services and without running n8n. Live testing in real n8n is NOT READY (`n8n.md`). Build scope: `contract.md` section 11 "Phase 4" (D-102..D-110).

## Levels
| Level | Meaning | Required checks |
|---|---|---|
| **Valid** | The file is structurally correct | Static validator passes |
| **Simulated** | The logic works on mock data | Valid + the latest test run has no failed case, no run error, and 100% branch coverage |
| Live | Works with the user's real services | Not offered. Users test it themselves |

Exports are blocked below Valid. A failing or incomplete test never blocks an export (D-106); it is shown, never hidden. Show the Simulated badge only when earned.
Required UI wording for Simulated (owner, D-116): "Every step passed with sample data in Flow Motion. Last step: add your credentials in n8n and run it once to go live." Confident and honest: say what was checked (sample data) and give the real-credentials run as a normal next step, never as a doubt. Never use "guaranteed".

## Static validator (produces Valid)
1. Workflow shape matches the expected n8n structure (Zod schema). No own key `__proto__`, `constructor`, or `prototype` at any depth (D-49).
2. Node names unique; every connection points to an existing node; output and input indexes are below the catalog's output/input count for that node (IF has 2 outputs, Merge has 2 inputs).
3. Exactly one trigger; no orphan nodes; no cycles except `splitInBatches` loops.
4. Every `type` is in the allowlist and `typeVersion` equals the catalog's.
5. Every node's parameters pass its Zod schema from the catalog, **and** the validator's own parameter table (D-50, `security.md` section 9): only the top-level names, mode values (`resource`, `operation`, …), and `options` keys the profiles emit; no raw SQL, delete, update, proxy, or code parameters; every mode in the table must be present except the profile `optionalModes` (`contract.md` section 7 "Accepted Phase 3a re-review details" item 3, D-71).
6. Expressions only use the supported subset: every string parameter that starts with `=` must be `=` followed by text in which each `{{ … }}` parses with the grammar in `contract.md` section 7 and that holds at least one `{{ … }}`; every `$node["…"]` names an upstream node (D-47); a string containing `{{` without the leading `=`, or a leading `=` with anything outside the grammar, fails. A lone literal (`{{ "x" }}`, `{{ 1 }}`) fails; literals appear only inside a comparison (D-71). The workflow `name` may not start with `=` or contain `{{` (D-53). A `respondToWebhook` `responseBody` must be JSON text of one flat object of scalars (D-71).
7. No secrets: run the secret scanner on the shared scan rendering of the whole output (`security.md` section 9, D-49). No node has a `credentials` key.
8. No excluded nodes. No `://` (any case, so also no `http://`) anywhere in a parameter string (D-51), and no `:` followed by `//`, `/\`, `\\`, or `\/`, as written or after removing every `{{ … }}` and joining the literal parts (D-71); an `httpRequest` URL must begin with a `YOUR_…_URL` placeholder (never a literal host or an expression); `httpRequest` `authentication` is `none` and it has no `jsonHeaders` or credential-type parameters (D-47); no forbidden header names or header prefixes (`node-catalog.md`, D-51, D-71); every destination parameter is exactly one `YOUR_…` token (D-50), and a missing destination parameter fails (2026-11-28, R3aR-3).
9. Every `YOUR_...` placeholder is listed in the setup checklist.
10. Size limit (256 KB of JSON) and node count limit (max 40 nodes).
The same rules apply to the FlowSpec before compiling (`contract.md` section 7, rules `F1`..`F13`; `F11` is retired from Phase 4, D-102; `F13`, webhook payload paths, D-91, is FlowSpec-only and tested in `tests/lib/flowspec/webhook-paths.test.ts` and `tests/lib/jobs/generate-webhook-paths.test.ts`), so the validator is a second, independent check on the compiler output. It reads only the compiled JSON, the checklist, and the generated catalog (`validateWorkflow`, Phase 3a). Rule 5 at this level means: every top-level parameter name exists in the catalog's definitions for that node and version, and option-type parameters hold one of the catalog's option values.

**Phase 3 flows:** flows generated before Phase 4 have no `test_spec` and no `flow_test_runs` row; they show "Valid" with the Phase 3 wording (`design.md`) until the user presses "Run test" (D-108).

## TestSpec (built by our code, never by the model; D-102)
The model no longer writes tests. `buildTestSpec(spec: FlowSpec, payloadFields: PayloadField[]) → TestSpec` in `src/lib/simulator/test-spec.ts` is pure and deterministic (same input, deep-equal output). It is built in the generation `simulate` step, stored in `flows.test_spec`, and re-run by `POST /api/flows/:id/test`.
```ts
PayloadField = { location: "body" | "query" | "params", name: FieldName }   // from the app's code, contract.md section 11 "Phase 4" P1
TestSpec = { version: 1,
             payloadFields: PayloadField[],          // 0..50, kept for the S2 check and for display
             cases: TestCase[] }                     // 1..12
TestCase = { id: string,                             // "case-1", "case-2", … in order
             name: string,                           // fixed by code: "Sample run", or "<node label>: <output label>" (≤ 120 chars)
             target: { nodeKey: string, output: number } | null,   // null for "Sample run"
             trigger: JsonValue,                     // the json of the single trigger item
             mocks: Record<string /* node key of a tier-2 node */, JsonValue[] /* 1..2 json objects */> }
```
Caps: serialized TestSpec at most 64 KB; strings in sample data at most 200 characters; object depth at most 8. Zod schema `testSpecSchema` (strict) lives in the new `src/schemas/test-run.ts`. The Phase 3 model-written shape is renamed `legacyTestSpecSchema` in `src/schemas/flowspec.ts` and stays only so stored Phase 3 specs parse (`FlowSpecDraft.tests` becomes optional and is never read, D-102).

### Sample data (S-build)
1. **Demanded paths (origin tracing).** For every `$json` and `$node["…"].json` reference in every node's params, the builder walks the FlowSpec graph upstream to find where that path comes from (`traceOrigin`, rules below; a `$json` path starts at the node's input 0, a `$node["<label>"].json` path starts at that node's output). The result is either a **fillable origin** (the trigger's `body`, `query`, `params`, or `headers`; or the output of a tier-2 node) with a path inside it, or **not fillable** (computed by a tier-1 node, or removed). Each fillable path is added to that origin's sample object.
   - Pass-through (path unchanged, continue upstream on input 0; `merge` continues on both inputs): `if`, `filter`, `switch`, `sort`, `limit`, `removeDuplicates`, `wait`, `noOp`, `merge`, `splitInBatches`, `respondToWebhook`.
   - `set`: a path whose first segment is an assigned field → not fillable; else if `keepOtherFields` → continue; else not fillable. `dateTime`: first segment equal to `as` → not fillable; else continue. `renameKeys`: first segment equal to a `to` → continue with the matching `from` path; first segment equal to a renamed `from` → not fillable; else continue. `splitOut` (field `F`): continue with `F` + `[0]` + path (the builder fills `F` with a list of 2 objects). `aggregate` (as `A`): a path `A[i].rest` continues with `rest`; anything else not fillable.
   - `webhook`: fillable only when the path starts with `body`, `query`, `params`, or `headers` and has at least two segments; any other path (for example `$json.start_date`) is **not** filled, so the run reports it (check S1, the BUG-1 class). `manualTrigger` and `scheduleTrigger`: never fillable (fixed outputs below). Tier-2 node: fillable (the path is added to its fake response).
2. **Trigger item.** `webhook`: `{ headers: { "content-type": "application/json", "user-agent": "flow-motion-test" } + demanded, params: demanded, query: demanded, body: demanded ∪ payloadFields with location body, webhookUrl: "https://n8n.example.com/webhook/<path param>", executionMode: "production" }` (`query` / `params` also get their `payloadFields`). `manualTrigger`: `{}`. `scheduleTrigger`: n8n's schedule output for `SIM_NOW` = `2026-01-15T09:00:00.000Z`: `{ timestamp: "2026-01-15T09:00:00.000Z", "Readable date": "January 15th 2026, 9:00:00 am", "Readable time": "9:00:00 am", "Day of week": "Thursday", Year: "2026", Month: "January", "Day of month": "15", Hour: "09", Minute: "00", Second: "00", Timezone: "UTC (UTC+00:00)" }`.
3. **Values** (first rule that matches, deterministic). *By usage* (wins over names): compared with `gt`/`gte`/`lt`/`lte` → number; `isTrue`/`isFalse` → boolean; `splitOut` field → list of 2 objects; `equals`/`notEquals` with a literal → that literal's type; `dateTime` `format` value → `"2026-01-15T09:00:00.000Z"`. *By name* (two checks on the last path segment as written: equals `id` in any case or ends with `Id`, `ID`, `_id`, `-id` → `"sample-id-1"`; starts with `is` or `has` followed by an uppercase letter or `_` (`isPaid`, `has_access`) → `true`; then on the segment lowercased with `_` and `-` removed): contains `email` → `"alex.morgan@example.com"`; `firstname` → `"Alex"`; `lastname` → `"Morgan"`; contains `name` → `"Alex Morgan"`; contains `phone` → `"+1 555 0100"`; ends with `date` or `day` → `"2026-01-16"`; ends with `at` or `time` → `"2026-01-16T09:00:00.000Z"`; contains `amount`, `price`, `total`, `cost`, `count`, `qty`, `quantity` → `42`; equals `enabled`, `active`, `verified` → `true`; contains `url` or `link` → `"https://example.com/sample"`; contains `status` or `state` → `"active"`; contains `password`, `secret`, `token`, `key` → `"sample-value"` (never secret-looking); otherwise `"sample text"`. A second item (list or second row) uses the same rule with `2` in place of `1` and `-2` after text values.
4. **Base case "Sample run"** satisfies every condition on its own: for each `if` / `filter` condition whose operands trace to fillable origins, the origin value is set so the condition is true (`equals` literal → the literal; `notEquals` → literal + `"-other"`; `contains` → `"sample "` + literal; `notContains` → `"sample text"`; `gt` → literal + 1; `gte` / `lte` → the literal; `lt` → literal − 1; `exists` → present; `notExists` → removed; `isTrue` → `true`; `isFalse` → `false`; two references with `equals` → both get the first one's value); `switch` value → its first case. Later assignments to the same origin path win.
5. **Targeted cases.** Run the base case; then for each branch output not yet taken (order: nodes in layout order, outputs ascending), build a variant of the base sample: `if` false / `filter` removed → make the first condition false for `and`, every condition false for `or` (`equals` → literal + `"-other"`, `gt` → literal − 1, `exists` → removed, `isTrue` → `false`, the reverse for the others); `switch` case `i` → value = case `i`; `switch` fallback → a value equal to no case (`"sample-other"`, or the largest numeric case + 1). Run it; skip outputs already covered. At most 12 cases in total. A branch whose operands are not fillable gets no case and stays uncovered.

## Simulator engine (`src/lib/simulator`)
`simulate(spec: FlowSpec, testSpec: TestSpec) → TestRunResult` (pure, runtime-neutral, deterministic).
- **Platform-neutral (Phase 5a, D-121).** The TestSpec builder, simulator, checks, and `TestRun` work on the FlowSpec only and are the same for every automation platform; `SIMULATOR_VERSION` is unchanged by Phase 5a. A platform whose runtime behaves differently for a step adds a simulator rule in its own phase (none now).
- **No code from the model or the repo runs.** No `eval`, `Function`, dynamic `import`, `RegExp` built from data, network, timers, `Date.now`, or `Math.random`. The clock is `SIM_NOW`.
- **Evaluator.** Walks the AST from the existing expression parser (`src/lib/flowspec/expression.ts`, `contract.md` section 7 grammar). A path reads own properties only (`Object.hasOwn`); a missing segment gives `undefined`. A `Text` that is exactly one `{{ … }}` (after the compiler's `=`) evaluates to the raw value; otherwise each `{{ … }}` is turned into text (`undefined` / `null` → empty text, objects and lists → JSON) and joined with the literal parts. Comparisons: same type → strict; number and numeric text → numeric; `null` and `undefined` equal each other; anything else unequal; `>`/`<` only on two numbers or two texts.
- **Items and order.** Each connection carries a list of `{ json }` items. A node runs once per incoming batch on all its items; a node that receives no items does not run (`not_reached`). Nodes run in n8n v1 order: depth first from the trigger, following outputs in index order. `merge` runs once, after every upstream branch that can still reach it has finished, with input 0 items then input 1 items. `splitInBatches`: emits batches of `batchSize` on output 1 (`loop`), collects what returns through the loop edge, and emits everything collected on output 0 (`done`) when no batch is left.
- **Per-node behaviour** (tier 1 is implemented as n8n documents it; tier 2 never calls out):

| Node | Simulated behaviour |
|---|---|
| `manualTrigger`, `webhook`, `scheduleTrigger` | One item: `testCase.trigger` |
| `if` | Each item goes to output 0 when the conditions hold (`combine` and / or), else output 1 |
| `filter` | Items that pass go to output 0; the others are dropped (counted as the "removed" branch) |
| `switch` | Each item goes to the first case equal to `value`, else to the fallback output when `fallback`, else is dropped |
| Condition operators | As the profile emits them (`conditions.ts`, loose type validation): `equals` / `notEquals` typed by the literal (number, boolean, else text); `contains` / `notContains` on text; `gt`..`lte` on numbers (numeric text is converted); `exists` / `notExists` test for `undefined`; `isTrue` / `isFalse` on booleans (`"true"` / `"false"` are converted). A value that cannot be converted to the operator's type is check S3 (n8n stops with an error there) |
| `set` | Each field evaluated per item; `keepOtherFields` false → only the set fields |
| `renameKeys` | Moves `from` to `to` (top level `to`) |
| `sort` | Stable sort by the keys in order; numbers numerically, text by code unit order, missing values last |
| `limit` | First or last `maxItems` |
| `removeDuplicates` | Keeps the first item of each group of equal values of `fields` (all fields when empty) |
| `splitOut` | One item per list element (objects as they are; other values as `{ <last segment of field>: value }`); not a list → S3 |
| `aggregate` | One item `{ <as>: [every item's json] }` |
| `dateTime` | `now` → `<as>` = `SIM_NOW` as ISO text; `format` → the value parsed as ISO date or `yyyy-MM-dd`, written in the chosen format in UTC; not a date → S3 |
| `wait` | Passes items on at once (no delay) |
| `noOp`, `merge` (append) | Passes items on |
| `stopAndError` | Step status `stopped`; the case ends there (n8n stops the execution); not a failure |
| `respondToWebhook` | Records the reply as an action (`reply`); passes items on |
| `httpRequest` | Records "would call" with method, `<baseUrl placeholder><path>`, query, headers, body; output = mocks |
| `emailSend`, `gmail` | Records "would send an email" with from / to placeholders, subject, text; output = mocks |
| `slack`, `discord`, `telegram` | Records "would post a message" with the channel / chat placeholder and text; output = mocks |
| `googleSheets` append, `airtable`, `notion`, `github`, `postgres` / `supabase` insert | Records "would write" with the target placeholders or table and the fields; output = mocks |
| `googleSheets` read, `postgres` / `supabase` select | Records "would read" with the target; output = 2 mock rows (`min(limit, 2)` for select) |

- **Fake responses (`mocks`)** are built by the builder per tier-2 node: a fixed base shape merged with the demanded paths: `httpRequest` `{}`; `emailSend` `{ messageId: "sample-message-1" }`; `gmail` `{ id: "sample-message-1", threadId: "sample-thread-1" }`; `slack` `{ ok: true, ts: "1768467600.000100" }`; `discord` `{ id: "sample-message-1" }`; `telegram` `{ message_id: 1 }`; `notion` `{ id: "sample-page-1" }`; `airtable` `{ id: "recSample0001", fields: <the fields written> }`; `github` `{ number: 1, title: <the title> }`; inserts and `googleSheets` append → the written columns; reads → 2 rows of demanded fields (plus `row_number` 2 and 3 for Sheets). Write and send nodes return one item per input item.
- **Limits:** at most 1,000 items on any connection, 50 loop rounds per `splitInBatches`, 20,000 node runs per case, 5 s wall clock (checked between node runs and inside every per-item loop; the only non-deterministic input, and it only ends the run), 2 MB of item data per case (counted item by item as each node's output is made, plus every text an expression produces and every object a Set field writes), and 64 K characters for one evaluated text (a `{{ … }}` join). The 5 s are **one budget shared** by building the TestSpec (its internal runs) and the run itself, per generation `simulate` step, per `persist`, and per `POST /api/flows/:id/test` (S4-1). When the budget runs out while the TestSpec is built, no further case is added (the cases built are the first cases of the full build); the run then ends with `limit`. `persist` accepts such a rebuild only when it is a prefix of the stored TestSpec and then stores the rebuild; the test route does not store a TestSpec cut short. Exceeding one ends the run with `error: "limit"`. An unexpected exception ends it with `error: "internal"` (logged by code only); neither is model feedback.

## Checks (a run's verdict)
Each check is recorded on the step where it happens, with a fixed sentence written by code (`design.md` "Test tab" lists them):
- **S1 missing value (error).** An expression in a node that runs reads a path that is `undefined` on the item (or a `$node["…"]` that has not run). Not raised for the left side of `exists` / `notExists`. This is the BUG-1 class: F13 catches it statically on the node right after the webhook; S1 also catches it further down (for example `webhook → if → set` reading `$json.full_name`).
- **S2 name differs from the app (warning).** Only when `payloadFields` for that location is not empty: the flow reads `body.<a>` and `<a>` is not in the app's fields, but a field `<b>` is equal to `<a>` once lowercased with `_` and `-` removed (for example `full_name` and `fullName`). Shown on the step; never fails the case, never feedback (D-105, OQ-44).
- **S3 wrong type (error).** A condition operand that cannot be converted to the operator's type; `splitOut` on a value that is not a list; `dateTime` `format` on a value that is not a date.
- A `YOUR_…` placeholder in a step's action, and a credential the node needs, are **expected setup**, listed in `TestRun.expectedSetup`, never failures.
- A case **passes** when none of its steps has an error. The run **passes** when every case passes and `error` is null. **Coverage:** every output of every `if` (2), `switch` (cases, plus fallback when set), and `filter` (kept, removed) is one branch; covered when at least one item took it in any case. `level = "simulated"` exactly when the run passes and every branch is covered; otherwise `"valid"`.
- Uncovered branches are shown (`BranchCoverage.note`), not sent to the model: the model cannot fix the sample builder's limits (D-104).

## Generation (`contract.md` section 4)
`simulate` runs between `validate` and `persist`. Errors S1 and S3 go back to the model as feedback (rule id plus `node <n>` position, fixed hints) inside the existing cap of 3 started model calls. After the last call the flow is `ready` at level Valid with the failing run stored and shown, using the most recent draft that passed the validator (D-103). `persist` rebuilds the TestSpec and re-runs the simulator before writing (D-66 rule).

## Required automated tests (backend)
Validator: one failing test per rule above. Compiler: golden-file tests per node type. Secret scanner and path policy: see `security.md`. **Simulator (mandatory, `contract.md` section 11 "Phase 4" B9):** per-node behaviour tests for all 32 node types; evaluator tests per grammar production; S1, S2, S3 positive and negative cases; the BUG-1 flow; coverage and level rules; determinism (two runs deep-equal); limits; no `eval` / `Function` (source test).

## Platform conformance (D-132; `contract.md` section 11 "Phase 5a" P6)
The simulator proves the logic on sample data; it does not prove that a platform accepts the file. So every platform needs, before it goes live and again after every catalog refresh:
1. **Catalog from the platform's official, current definitions**, generated (never hand-written) and pinned to a version (n8n: `node-catalog.md` "How the catalog is built", pin `2.49.5` / `2.49.5+fm2` until B10).
2. **Refresh process** written down and followed: check the newest stable release, bump the pin, regenerate, fix what the consistency test flags, run the compiler, validator, and simulator tests, then item 5. Never upgraded silently.
3. **Exporter goldens** in that version's exact file format (`tests/conformance/`; n8n: one per spec in `tests/conformance/specs/`).
4. **Simulator mapping table** (added here when a platform is added): each platform step → the FlowSpec step type it is built from, and every known runtime difference from the shared simulator, each fixed by a per-platform simulator rule (none today). n8n: identity mapping over the 32 types; the simulator follows n8n's documented behaviour (OQ-46).
5. **Real import conformance:** a dev-only script imports every golden into a real, pinned instance and asserts import success, matching step and connection counts, and no unknown-step or parameter error. n8n: `npm run test:n8n-import` (`scripts/n8n-import-test.mjs`; needs Docker, or `npx n8n@<pin>` with `--allow-npx`; skips cleanly without a runner, and a skip does **not** count as a pass). Until it passes for the current pin, that platform's exports are "unverified import". **Running** the imported flows in the real platform is not part of this yet: for n8n it is the NOT READY plan in `n8n.md` (OQ-53). Never user-facing.
**n8n now (B10):** check the newest n8n release, regenerate the catalog if it changed (stop and report first if a `typeVersion`, node, or emitted parameter changed), and run `npm run test:n8n-import`.

## UI (frontend)
"Test" tab on the flow page (`design.md` "Test tab"): Run test button, result summary, branch coverage, each case with its steps (✓ / ✗, what would be sent, data preview), expected setup, the level badge in the header, and the required wording. The canvas does not highlight the path in Phase 4 (D-109). Phase 4b adds a paced replay of the stored run on the canvas (D-113; `design.md` "Test replay"); it reads the stored `TestRun` only and never simulates in the browser.
