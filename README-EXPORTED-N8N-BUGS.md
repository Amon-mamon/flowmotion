# Exported n8n flows — bugs found by running them

Live findings from actually importing and executing Flow Motion exports in n8n.
Import tests only prove a file opens; these are the failures that only appear at
runtime. Each entry states what broke, how to reproduce it, and what the product
should change.

Environment for all entries: self-hosted n8n on Ubuntu (Docker), Flow Motion
export imported by hand, webhook called with `curl`. Date: 2026-12-02.

---

## BUG-1 (high) · Webhook payload fields referenced as `$json.<field>` instead of `$json.body.<field>`

**Status:** found 2026-12-02, fixed 2026-12-03 (FlowSpec rule F13, D-91). Owner
confirmed the flow works after a manual edit.

### Symptom

The exported flow imports without warnings and executes without any error. The
webhook returns `{"message":"Workflow was started"}` and the n8n execution is
marked **Succeeded**, but every message is silently dropped:

- the If node takes the **false branch** (1 item), and
- every node after it stays **unexecuted**, so nothing is sent.

A user sees "the flow works but email/Slack is broken", which is the most
expensive kind of failure: no error to search for.

### Repro (owner's flow)

Flow: `webhook` → `if` → `set` → `emailSend` (originally `slack`).
The exported draft contained:

    If  →  {{ $json.start_date }}   is equal to   {{ $json.tomorrow_date }}
    If  →  {{ $json.status }}       is equal to   On Reservation
    Set →  {{ $json.full_name }} ({{ $json.car_plate_number }}) starts tomorrow

n8n's webhook node output is:

    { headers, params, query, body, webhookUrl, executionMode }

So the request payload lives under `body`, and every one of those references
resolved to `undefined`. `undefined === "On Reservation"` is false, so the If
node sent the item down the false branch. No error, no warning.

After editing the four expressions to `$json.body.start_date`,
`$json.body.tomorrow_date`, `$json.body.status`, `$json.body.full_name`
(and the same for `car_plate_number`), the flow took the true branch and the
email arrived with the expected text.

### Root cause

The model produced root-level paths. The prompt already says the right thing
(`src/lib/n8n-catalog/profiles/webhook.ts`):

> webhook: HTTP trigger; the request body is at `$json.body`.

The model ignored it, and nothing caught the mistake. `src/lib/flowspec/check.ts`
rule **F8** validates only the `$node["<label>"]` half of an expression: it
checks that the referenced label is an upstream node. It never checks that a
`$json.<path>` exists on the item that node actually receives. The compiler then
renders the FlowSpec path verbatim, so the export is syntactically valid and
semantically dead.

### Fix

Validator rule, scoped so it cannot break correct flows:

- For a node whose **direct upstream is the `webhook` trigger**, every
  `$json.<path>` must start with `body`, `headers`, `params`, `query`,
  `webhookUrl` or `executionMode`.
- A violation is fed back to the model through the existing 3-call feedback loop
  (`jobs.state.feedback`), so the model retries and corrects itself.
- **Do not** apply it after a `set` / `renameKeys` / HTTP node: there, root
  fields are legitimate. `$json.reminder_text` after a Set node is correct and
  must keep passing. Scope the rule from the FlowSpec graph, not globally.
- Prompt: add the rule to the F-list with one explicit sentence
  ("on the node directly after the webhook, payload fields are
  `$json.body.<field>`; never `$json.<field>`").
- The same gap exists for `$node["Webhook"].json.<path>`; decide whether this
  round covers it (same bug, other syntax).
- Do **not** solve it by rewriting `$json.x` to `$json.body.x` in the compiler:
  that guesses intent (the model may have meant `headers`) and hides model
  errors instead of teaching the model.

### Tests

1. webhook → if with `leftValue: $json.start_date` is rejected by the new rule
   and the failure is recorded as feedback.
2. webhook → if with `$json.body.start_date` passes.
3. webhook → set → email using `$json.<assignedField>` still passes (regression
   guard against over-reach).
4. Integration: model mock returns the root-path draft once, then the corrected
   draft — the job succeeds on the retry with `modelCalls = 2`.

### Severity

High. It affects the most common trigger type, it fails silently, and it makes
the generated flow worthless until a human debugs expressions. No security
impact and no schema impact: no migration, no DTO change.

### Conformance note

Import-only conformance (`npm run test:n8n-import`) cannot catch this class of
bug: the file imports perfectly. Catching it needs either the static rule above
or one real webhook call per trigger type in the conformance run (dev/CI import
testing is allowed from Phase 3, D-9).

---

## Not a bug in this report

Listed so nobody chases them:

| Thing | Why it is not a product bug |
|---|---|
| Slack node swapped for Gmail/emailSend | Owner edited the downloaded JSON by hand; the stored spec still says Slack. Expected |
| Empty email body after setting Email Format to **HTML** | n8n sends the HTML field and ignores Text. User setting, not the export |
| Set node's field name lost / Text field empty after import | n8n UI/import artifact while editing by hand |
| Execution marked "Succeeded" although the false branch ran | n8n behaviour: no node failed |

## Loose observations (not defects, maybe worth a line in the docs)

- After import, n8n can drop the node credential link and a Set field name
  without warning. Reinforces that `importVerified` must mean "imported **and**
  executed", not just "opened".
- The flow page and setup checklist describe the stored spec, so they keep
  describing Slack after the user edits their exported JSON. Nothing wrong, but
  users may expect the two to match.
