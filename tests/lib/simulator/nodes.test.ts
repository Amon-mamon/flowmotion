import { describe, expect, it } from "vitest";

import { NODE_PROFILES } from "@/lib/n8n-catalog/profiles";
import { simulate } from "@/lib/simulator";
import { parseDate } from "@/lib/simulator/run";
import type { TestSpec } from "@/schemas/test-run";

import { chain, MANUAL, node, outputItems, runCase, spec, stepOf, WEBHOOK } from "./helpers";

/**
 * Per-node behaviour for all 32 allowed node types (docs/testing.md
 * "Simulator engine" table; contract section 11 "Phase 4" B9 "Nodes").
 */

const ROWS = [
  { name: "b", n: 2, tag: "x" },
  { name: "a", n: 10, tag: "x" },
  { name: "c", tag: "y" },
];

/** start → split (rows) → <node>: every row becomes an item. */
function withRows(target: ReturnType<typeof node>, extra: ReturnType<typeof node>[] = [], edges = chain("start", "split", target.key)) {
  return spec([MANUAL(), node("split", "splitOut", { field: "rows" }, "Split"), target, ...extra], edges);
}

const covered = new Set<string>();
const type = (name: string) => {
  covered.add(name);
  return name;
};

describe("simulator: per-node behaviour", () => {
  it("manualTrigger: one item, the case trigger", () => {
    const flow = spec([node("start", type("manualTrigger"), {}, "Start")], []);
    const run = runCase(flow, {});
    expect(stepOf(run, "start")).toMatchObject({ status: "passed", itemsIn: 0, itemsOut: 1, input: null });
  });

  it("webhook: one item, the case trigger", () => {
    const flow = spec([node("hook", type("webhook"), { path: "orders", method: "POST", respond: "immediately" }, "Webhook")], []);
    const run = runCase(flow, { body: { id: "1" } });
    expect(JSON.parse(stepOf(run, "hook").output!.text)).toEqual({ body: { id: "1" } });
  });

  it("scheduleTrigger: one item, the case trigger", () => {
    const flow = spec([node("tick", type("scheduleTrigger"), { cron: "0 9 * * 1" }, "Tick")], []);
    expect(stepOf(runCase(flow, { timestamp: "2026-01-15T09:00:00.000Z" }), "tick").itemsOut).toBe(1);
  });

  it("if: items go to true or false", () => {
    const flow = withRows(
      node("check", type("if"), { conditions: [{ left: "{{ $json.tag }}", op: "equals", right: "x" }], combine: "and" }, "Check"),
    );
    const step = outputItems(flow, { rows: ROWS }, "check")!;
    expect(step.itemsOut).toBe(3);
    expect([...step.outputsTaken]).toEqual([0, 1]);
    const run = runCase(flow, { rows: ROWS });
    expect(stepOf(run, "check").branchesTaken).toEqual(["true", "false"]);
    expect(run.branches.map((branch) => [branch.outputLabel, branch.covered])).toEqual([
      ["true", true],
      ["false", true],
    ]);
  });

  it("if: or combine", () => {
    const flow = withRows(
      node(
        "check",
        "if",
        {
          conditions: [
            { left: "{{ $json.name }}", op: "equals", right: "zzz" },
            { left: "{{ $json.tag }}", op: "equals", right: "y" },
          ],
          combine: "or",
        },
        "Check",
      ),
    );
    const run = runCase(flow, { rows: ROWS });
    expect(stepOf(run, "check").branchesTaken).toEqual(["true", "false"]);
  });

  it("filter: kept and removed", () => {
    const flow = withRows(
      node("keep", type("filter"), { conditions: [{ left: "{{ $json.n }}", op: "gt", right: 5 }], combine: "and" }, "Keep"),
    );
    const run = runCase(flow, { rows: ROWS.slice(0, 2) });
    expect(stepOf(run, "keep")).toMatchObject({ itemsIn: 2, itemsOut: 1, branchesTaken: ["kept", "removed"] });
    expect(run.branches.map((branch) => [branch.outputLabel, branch.covered])).toEqual([
      ["kept", true],
      ["removed", true],
    ]);
    // R4-1: only what happened is shown, never "none" for a filter that kept items.
    const allKept = runCase(flow, { rows: ROWS.slice(1, 2) });
    expect(stepOf(allKept, "keep").branchesTaken).toEqual(["kept"]);
    const noneKept = runCase(flow, { rows: [{ n: 1 }] });
    expect(stepOf(noneKept, "keep").branchesTaken).toEqual(["removed"]);
  });

  it("switch: each case, fallback, and dropped without fallback", () => {
    const sw = (fallback: boolean) =>
      withRows(node("route", type("switch"), { value: "{{ $json.tag }}", cases: ["x", "z"], fallback }, "Route"));
    const withFallback = outputItems(sw(true), { rows: ROWS }, "route")!;
    expect([...withFallback.outputsTaken].sort()).toEqual([0, 2]);
    expect(withFallback.itemsOut).toBe(3);
    const without = outputItems(sw(false), { rows: ROWS }, "route")!;
    expect(without.itemsOut).toBe(2); // "y" is dropped
    const numeric = withRows(node("route", "switch", { value: "{{ $json.n }}", cases: [2, 10], fallback: false }, "Route"));
    expect([...outputItems(numeric, { rows: ROWS }, "route")!.outputsTaken].sort()).toEqual([0, 1]);
  });

  it("set: keepOtherFields true and false", () => {
    const keep = spec(
      [MANUAL(), node("shape", type("set"), { fields: [{ name: "full", value: "{{ $json.first }} M" }], keepOtherFields: true }, "Shape")],
      chain("start", "shape"),
    );
    expect(JSON.parse(stepOf(runCase(keep, { first: "Al" }), "shape").output!.text)).toEqual({ first: "Al", full: "Al M" });
    const only = spec(
      [MANUAL(), node("shape", "set", { fields: [{ name: "n", value: "{{ $json.n }}" }], keepOtherFields: false }, "Shape")],
      chain("start", "shape"),
    );
    expect(JSON.parse(stepOf(runCase(only, { n: 3, other: 1 }), "shape").output!.text)).toEqual({ n: 3 });
  });

  it("renameKeys: moves from to to", () => {
    const flow = spec(
      [MANUAL(), node("rename", type("renameKeys"), { keys: [{ from: "a.b", to: "c" }, { from: "x", to: "y" }] }, "Rename")],
      chain("start", "rename"),
    );
    expect(JSON.parse(stepOf(runCase(flow, { a: { b: 1, k: 2 }, x: 3 }), "rename").output!.text)).toEqual({ a: { k: 2 }, c: 1, y: 3 });
  });

  it("sort: stable, numbers numerically, missing values last", () => {
    const flow = withRows(node("order", type("sort"), { by: [{ field: "n", order: "asc" }] }, "Order"));
    const step = outputItems(flow, { rows: [{ id: 1 }, { n: 10, id: 2 }, { n: 2, id: 3 }, { n: 2, id: 4 }] }, "order")!;
    expect(step.firstOutput!.map((item) => item.id)).toEqual([3, 4, 2, 1]);
    const desc = withRows(node("order", "sort", { by: [{ field: "name", order: "desc" }] }, "Order"));
    expect(outputItems(desc, { rows: ROWS }, "order")!.firstOutput!.map((item) => item.name)).toEqual(["c", "b", "a"]);
  });

  it("limit: first and last", () => {
    const first = withRows(node("cap", type("limit"), { maxItems: 2, keep: "first" }, "Cap"));
    expect(outputItems(first, { rows: ROWS }, "cap")!.firstOutput!.map((item) => item.name)).toEqual(["b", "a"]);
    const last = withRows(node("cap", "limit", { maxItems: 2, keep: "last" }, "Cap"));
    expect(outputItems(last, { rows: ROWS }, "cap")!.firstOutput!.map((item) => item.name)).toEqual(["a", "c"]);
  });

  it("removeDuplicates: with and without fields", () => {
    const byTag = withRows(node("dedupe", type("removeDuplicates"), { fields: ["tag"] }, "Dedupe"));
    expect(outputItems(byTag, { rows: ROWS }, "dedupe")!.firstOutput!.map((item) => item.name)).toEqual(["b", "c"]);
    const all = withRows(node("dedupe", "removeDuplicates", { fields: [] }, "Dedupe"));
    expect(outputItems(all, { rows: [{ a: 1, b: 2 }, { b: 2, a: 1 }, { a: 2 }] }, "dedupe")!.itemsOut).toBe(2);
  });

  it("splitOut: a list gives one item per element; a non-list is S3 and ends the case", () => {
    const flow = spec(
      [MANUAL(), node("split", type("splitOut"), { field: "tags" }, "Split"), node("after", "noOp", {}, "After")],
      chain("start", "split", "after"),
    );
    const ok = outputItems(flow, { tags: ["a", { k: 1 }] }, "split")!;
    expect(ok.firstOutput).toEqual([{ tags: "a" }, { k: 1 }]);
    const run = runCase(flow, { tags: "a,b" });
    expect(stepOf(run, "split")).toMatchObject({ status: "failed", problems: [{ rule: "S3", text: "Expects a list in tags, but its value is text." }] });
    expect(stepOf(run, "after").status).toBe("not_reached");
  });

  it("aggregate: one item holding every item", () => {
    const flow = withRows(node("all", type("aggregate"), { as: "rows" }, "All"));
    const step = outputItems(flow, { rows: ROWS }, "all")!;
    expect(step.firstOutput).toEqual([{ rows: ROWS }]);
  });

  it("dateTime: a missing value is S1 only (no second S3); the case stops there (R4-3, OQ-47)", () => {
    const flow = spec(
      [
        MANUAL(),
        node("when", "dateTime", { operation: "format", value: "{{ $json.d }}", format: "yyyy-MM-dd", as: "out" }, "When"),
        node("after", "noOp", {}, "After"),
      ],
      chain("start", "when", "after"),
    );
    const run = runCase(flow, {});
    expect(stepOf(run, "when").problems.map((problem) => problem.rule)).toEqual(["S1"]);
    expect(stepOf(run, "after").status).toBe("not_reached");
  });

  it("dateTime: now, every format, and a non-date (S3)", () => {
    const now = spec([MANUAL(), node("when", type("dateTime"), { operation: "now", as: "at" }, "When")], chain("start", "when"));
    expect(JSON.parse(stepOf(runCase(now, {}), "when").output!.text)).toEqual({ at: "2026-01-15T09:00:00.000Z" });
    const format = (fmt: string) =>
      spec([MANUAL(), node("when", "dateTime", { operation: "format", value: "{{ $json.d }}", format: fmt, as: "out" }, "When")], chain("start", "when"));
    const out = (fmt: string, d: string) => JSON.parse(stepOf(runCase(format(fmt), { d }), "when").output!.text).out;
    expect(out("yyyy-MM-dd", "2026-03-05T22:30:00.000Z")).toBe("2026-03-05");
    expect(out("yyyy-MM-dd HH:mm", "2026-03-05T22:30:00+02:00")).toBe("2026-03-05 20:30");
    expect(out("iso", "2026-03-05")).toBe("2026-03-05T00:00:00.000Z");
    const bad = runCase(format("iso"), { d: "next tuesday" });
    expect(stepOf(bad, "when").problems).toEqual([
      { rule: "S3", severity: "error", text: "Expects a date in $json.d, but its value is not a date." },
    ]);
    expect(parseDate("2026-02-30")).toBeNull();
  });

  it("wait: passes items on at once", () => {
    const flow = spec([MANUAL(), node("pause", type("wait"), { seconds: 3600 }, "Pause")], chain("start", "pause"));
    expect(stepOf(runCase(flow, { a: 1 }), "pause")).toMatchObject({ status: "passed", itemsOut: 1 });
  });

  it("noOp: passes items on", () => {
    const flow = spec([MANUAL(), node("nothing", type("noOp"), {}, "Nothing")], chain("start", "nothing"));
    expect(stepOf(runCase(flow, { a: 1 }), "nothing").itemsOut).toBe(1);
  });

  it("merge: both inputs in order, and one branch not taken", () => {
    const flow = withRows(
      node("check", "if", { conditions: [{ left: "{{ $json.tag }}", op: "equals", right: "x" }], combine: "and" }, "Check"),
      [node("join", type("merge"), { mode: "append" }, "Join")],
      [...chain("start", "split", "check"), { from: "check", to: "join", output: 1, input: 1 }, { from: "check", to: "join", output: 0, input: 0 }],
    );
    const step = outputItems(flow, { rows: ROWS }, "join")!;
    expect(step.runs).toBe(1);
    expect(step.firstOutput!.map((item) => item.name)).toEqual(["b", "a", "c"]);
    const one = outputItems(flow, { rows: ROWS.slice(0, 2) }, "join")!;
    expect(one.firstOutput!.map((item) => item.name)).toEqual(["b", "a"]);
  });

  it("splitInBatches: 5 items by 2 → 3 rounds, then done with 5", () => {
    const flow = spec(
      [
        MANUAL(),
        node("split", "splitOut", { field: "rows" }, "Split"),
        node("loop", type("splitInBatches"), { batchSize: 2 }, "Loop"),
        node("body", "noOp", {}, "Body"),
        node("after", "noOp", {}, "After"),
      ],
      [
        ...chain("start", "split", "loop"),
        { from: "loop", to: "body", output: 1 },
        { from: "body", to: "loop" },
        { from: "loop", to: "after", output: 0 },
      ],
    );
    const rows = [1, 2, 3, 4, 5].map((n) => ({ n }));
    const trigger = { rows };
    expect(outputItems(flow, trigger, "body")!.runs).toBe(3);
    const after = outputItems(flow, trigger, "after")!;
    expect(after.runs).toBe(1);
    expect(after.itemsIn).toBe(5);
    const run = runCase(flow, trigger);
    expect(stepOf(run, "loop").branchesTaken).toEqual(["done", "loop"]);
  });

  it("stopAndError: the case ends as stopped, not failed", () => {
    const flow = spec(
      [MANUAL(), node("halt", type("stopAndError"), { message: "Stop here" }, "Halt")],
      chain("start", "halt"),
    );
    const run = runCase(flow, {});
    expect(stepOf(run, "halt").status).toBe("stopped");
    expect(run.cases[0]).toMatchObject({ passed: true, stopped: true });
    expect(run.passed).toBe(true);
  });

  it("respondToWebhook: records the reply and passes items on", () => {
    const flow = spec(
      [
        WEBHOOK("respondNode"),
        node("reply", type("respondToWebhook"), { statusCode: 202, body: [{ name: "ok", value: true }] }, "Reply"),
      ],
      chain("hook", "reply"),
    );
    const step = stepOf(runCase(flow, { body: {} }), "reply");
    expect(step.action).toEqual({ kind: "reply", text: "Would answer the caller with status 202", fields: [{ name: "ok", value: "true" }], count: 1 });
    expect(step.itemsOut).toBe(1);
  });

  const tier2: [string, Record<string, unknown>, string, string, { name: string; value: string }[], unknown][] = [
    [
      "httpRequest",
      {
        method: "POST",
        baseUrl: "YOUR_APP_URL",
        path: "/orders/{{ $json.id }}",
        query: [{ name: "page", value: 2 }],
        headers: [{ name: "X_Trace", value: "t" }],
        jsonBody: [{ name: "total", value: "{{ $json.total }}" }],
      },
      "call",
      "Would call POST YOUR_APP_URL/orders/7",
      [
        { name: "?page", value: "2" },
        { name: "header X_Trace", value: "t" },
        { name: "total", value: "42" },
      ],
      {},
    ],
    [
      "emailSend",
      { from: "YOUR_FROM_EMAIL", to: "YOUR_TEAM_EMAIL", subject: "Order {{ $json.id }}", text: "Total {{ $json.total }}" },
      "send",
      "Would send an email from YOUR_FROM_EMAIL to YOUR_TEAM_EMAIL",
      [
        { name: "Subject", value: "Order 7" },
        { name: "Text", value: "Total 42" },
      ],
      { messageId: "sample-message-1" },
    ],
    ["gmail", { to: "YOUR_TEAM_EMAIL", subject: "S", message: "M" }, "send", "Would send an email to YOUR_TEAM_EMAIL", [{ name: "Subject", value: "S" }, { name: "Message", value: "M" }], { id: "sample-message-1", threadId: "sample-thread-1" }],
    ["slack", { channel: "YOUR_SLACK_CHANNEL", text: "Order {{ $json.id }}" }, "send", "Would post a Slack message to YOUR_SLACK_CHANNEL", [{ name: "Text", value: "Order 7" }], { ok: true, ts: "1768467600.000100" }],
    ["discord", { text: "Hi" }, "send", "Would post a Discord message", [{ name: "Text", value: "Hi" }], { id: "sample-message-1" }],
    ["telegram", { chatId: "YOUR_TELEGRAM_CHAT_ID", text: "Hi" }, "send", "Would send a Telegram message to YOUR_TELEGRAM_CHAT_ID", [{ name: "Text", value: "Hi" }], { message_id: 1 }],
    ["notion", { databaseId: "YOUR_NOTION_DATABASE_ID", title: "{{ $json.id }}" }, "write", "Would create a page in YOUR_NOTION_DATABASE_ID", [{ name: "Title", value: "7" }], { id: "sample-page-1" }],
    [
      "airtable",
      { baseId: "YOUR_AIRTABLE_BASE_ID", table: "YOUR_AIRTABLE_TABLE", fields: [{ name: "Total", value: "{{ $json.total }}" }] },
      "write",
      "Would create a record in YOUR_AIRTABLE_TABLE of YOUR_AIRTABLE_BASE_ID",
      [{ name: "Total", value: "42" }],
      { id: "recSample0001", fields: { Total: 42 } },
    ],
    [
      "github",
      { owner: "YOUR_GITHUB_OWNER", repo: "YOUR_GITHUB_REPO", title: "Order {{ $json.id }}", body: "B" },
      "write",
      "Would open an issue in YOUR_GITHUB_OWNER/YOUR_GITHUB_REPO",
      [{ name: "Title", value: "Order 7" }, { name: "Body", value: "B" }],
      { number: 1, title: "sample text" },
    ],
  ];

  it.each(tier2)("%s: records the action with the first item's values and returns the fake response", (name, params, kind, text, fields, mock) => {
    type(name);
    const flow = spec([MANUAL(), node("svc", name, params, "Service")], chain("start", "svc"));
    const run = runCase(flow, { id: 7, total: 42 }, { svc: [mock as Record<string, unknown>] });
    const step = stepOf(run, "svc");
    expect(step.action).toEqual({ kind, text, fields, count: 1 });
    expect(JSON.parse(step.output!.text)).toEqual(mock);
    expect(step.problems).toEqual([]);
  });

  it("googleSheets: append writes, read returns 2 rows", () => {
    type("googleSheets");
    const append = spec(
      [MANUAL(), node("sheet", "googleSheets", { operation: "append", documentId: "YOUR_SHEET_ID", sheetName: "YOUR_SHEET_NAME", columns: [{ name: "Id", value: "{{ $json.id }}" }] }, "Sheet")],
      chain("start", "sheet"),
    );
    expect(stepOf(runCase(append, { id: 7 }, { sheet: [{ Id: 7 }] }), "sheet").action).toEqual({
      kind: "write",
      text: "Would add a row to YOUR_SHEET_NAME in YOUR_SHEET_ID",
      fields: [{ name: "Id", value: "7" }],
      count: 1,
    });
    const read = spec(
      [MANUAL(), node("sheet", "googleSheets", { operation: "read", documentId: "YOUR_SHEET_ID", sheetName: "YOUR_SHEET_NAME" }, "Sheet")],
      chain("start", "sheet"),
    );
    const step = stepOf(runCase(read, {}, { sheet: [{ row_number: 2 }, { row_number: 3 }] }), "sheet");
    expect(step.action?.text).toBe("Would read rows from YOUR_SHEET_NAME in YOUR_SHEET_ID");
    expect(step.itemsOut).toBe(2);
  });

  it.each(["postgres", "supabase"])("%s: insert writes; select reads up to min(limit, 2) rows", (name) => {
    type(name);
    const insert = spec(
      [MANUAL(), node("db", name, { operation: "insert", table: "orders", columns: [{ name: "total", value: "{{ $json.total }}" }] }, "Db")],
      chain("start", "db"),
    );
    expect(stepOf(runCase(insert, { total: 5 }, { db: [{ total: 5 }] }), "db").action).toEqual({
      kind: "write",
      text: "Would insert a row into orders",
      fields: [{ name: "total", value: "5" }],
      count: 1,
    });
    const select = (limit: number) =>
      spec([MANUAL(), node("db", name, { operation: "select", table: "orders", limit }, "Db")], chain("start", "db"));
    const rows = [{ id: 1 }, { id: 2 }];
    const step = stepOf(runCase(select(50), {}, { db: rows }), "db");
    expect(step.action?.text).toBe("Would read up to 50 rows from orders");
    expect(step.itemsOut).toBe(2);
    expect(stepOf(runCase(select(1), {}, { db: rows }), "db").itemsOut).toBe(1);
  });

  it("write and send nodes return one item per input item; count is the input count", () => {
    const flow = withRows(node("svc", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.name }}" }, "Service"));
    const run = runCase(flow, { rows: ROWS }, { svc: [{ ok: true }] });
    expect(stepOf(run, "svc")).toMatchObject({ itemsIn: 3, itemsOut: 3, action: { count: 3, fields: [{ name: "Text", value: "b" }] } });
  });

  it("covers all 32 allowed node types", () => {
    expect([...covered].sort()).toEqual(Object.keys(NODE_PROFILES).map((key) => key.slice("n8n-nodes-base.".length)).sort());
  });
});

describe("simulator: limits and determinism", () => {
  const loopFlow = (batchSize: number) =>
    spec(
      [
        MANUAL(),
        node("split", "splitOut", { field: "rows" }, "Split"),
        node("loop", "splitInBatches", { batchSize }, "Loop"),
        node("body", "noOp", {}, "Body"),
      ],
      [...chain("start", "split", "loop"), { from: "loop", to: "body", output: 1 }, { from: "body", to: "loop" }],
    );
  const testSpec = (trigger: Record<string, unknown>): TestSpec =>
    ({ version: 1, payloadFields: [], cases: [{ id: "case-1", name: "Sample run", target: null, trigger, mocks: {} }] }) as TestSpec;

  it("more than 50 loop rounds ends the run with error limit", () => {
    const rows = Array.from({ length: 51 }, (_, n) => ({ n }));
    expect(simulate(loopFlow(1), testSpec({ rows })).error).toBe("limit");
    expect(simulate(loopFlow(1), testSpec({ rows: rows.slice(0, 50) })).error).toBeNull();
  });

  it("more than 1,000 items on a connection ends the run with error limit", () => {
    const flow = spec([MANUAL(), node("split", "splitOut", { field: "rows" }, "Split")], chain("start", "split"));
    expect(simulate(flow, testSpec({ rows: Array.from({ length: 1001 }, () => 1) })).error).toBe("limit");
  });

  it("2 MB of item data per case ends the run with error limit", () => {
    const flow = spec(
      [MANUAL(), node("split", "splitOut", { field: "rows" }, "Split"), node("all", "aggregate", { as: "a" }, "All"), node("again", "aggregate", { as: "b" }, "Again")],
      chain("start", "split", "all", "again"),
    );
    const rows = Array.from({ length: 1000 }, () => ({ t: "x".repeat(800) }));
    expect(simulate(flow, testSpec({ rows })).error).toBe("limit");
  });

  it("the 5 s clock ends the run with error limit; a run error is never a failed case of its own", () => {
    let now = 0;
    const result = simulate(loopFlow(1), testSpec({ rows: [{ n: 1 }, { n: 2 }] }), { clock: () => (now += 3000) });
    expect(result.error).toBe("limit");
    const run = runCase(loopFlow(1), { rows: [{ n: 1 }] });
    expect(run.error).toBeNull();
  });

  it("two runs are deep-equal", () => {
    const spec1 = testSpec({ rows: ROWS });
    expect(simulate(loopFlow(2), spec1)).toEqual(simulate(loopFlow(2), spec1));
  });
});
