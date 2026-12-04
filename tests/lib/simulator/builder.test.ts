import { describe, expect, it } from "vitest";

import { buildTestSpec } from "@/lib/simulator";
import { valueByName } from "@/lib/simulator/sample";
import { testSpecSchema, type TestSpec } from "@/schemas/test-run";

import { loadSpec, SPEC_NAMES } from "../flow/helpers";
import { chain, MANUAL, node, runFlow, spec, WEBHOOK } from "./helpers";

/** TestSpec builder (docs/testing.md "Sample data"; contract section 11 "Phase 4" B4, B9 "Builder"). */

const body = (testSpec: TestSpec, index = 0) => (testSpec.cases[index]!.trigger as { body: Record<string, unknown> }).body;

const ifNode = (key: string, conditions: unknown[], combine: "and" | "or" = "and") =>
  node(key, "if", { conditions, combine }, key.charAt(0).toUpperCase() + key.slice(1));

describe("buildTestSpec: origin tracing", () => {
  it("webhook: body / query / params / headers paths with 2+ segments are filled; a root path is not", () => {
    const flow = spec(
      [
        WEBHOOK(),
        node(
          "shape",
          "set",
          {
            fields: [
              { name: "a", value: "{{ $json.body.email }}" },
              { name: "b", value: "{{ $json.query.page_count }}" },
              { name: "c", value: "{{ $json.params.orderId }}" },
              { name: "d", value: "{{ $json.headers.x_source }}" },
            ],
            keepOtherFields: false,
          },
          "Shape",
        ),
      ],
      chain("hook", "shape"),
    );
    const trigger = buildTestSpec(flow, []).cases[0]!.trigger as Record<string, Record<string, unknown>>;
    expect(trigger.body).toEqual({ email: "alex.morgan@example.com" });
    expect(trigger.query).toEqual({ page_count: 42 });
    expect(trigger.params).toEqual({ orderId: "sample-id-1" });
    expect(trigger.headers).toEqual({ "content-type": "application/json", "user-agent": "flow-motion-test", x_source: "sample text" });
    expect(trigger.webhookUrl).toBe("https://n8n.example.com/webhook/orders");
    expect(trigger.executionMode).toBe("production");
  });

  it("pass-through nodes keep the path; set, dateTime, renameKeys, splitOut and aggregate follow their rules", () => {
    const flow = spec(
      [
        WEBHOOK(),
        node("pass", "noOp", {}, "Pass"),
        node("keep", "set", { fields: [{ name: "made", value: "x" }], keepOtherFields: true }, "Keep"),
        node("when", "dateTime", { operation: "now", as: "now_at" }, "When"),
        node("rename", "renameKeys", { keys: [{ from: "body.customer", to: "who" }] }, "Rename"),
        node(
          "use",
          "set",
          {
            fields: [
              { name: "a", value: "{{ $json.body.total }}" }, // through rename, when, keep, pass → body.total
              { name: "b", value: "{{ $json.who.name }}" }, // renamed → body.customer.name
              { name: "c", value: "{{ $json.made }}" }, // assigned by Keep → not fillable
              { name: "d", value: "{{ $json.now_at }}" }, // written by When → not fillable
            ],
            keepOtherFields: false,
          },
          "Use",
        ),
      ],
      chain("hook", "pass", "keep", "when", "rename", "use"),
    );
    expect(body(buildTestSpec(flow, []))).toEqual({ total: 42, customer: { name: "Alex Morgan" } });
  });

  it("set without keepOtherFields stops tracing; splitOut fills a list of 2 objects; aggregate A[i].rest continues", () => {
    const drop = spec(
      [WEBHOOK(), node("only", "set", { fields: [{ name: "x", value: "1" }], keepOtherFields: false }, "Only"), node("use", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.body.name }}" }, "Use")],
      chain("hook", "only", "use"),
    );
    expect(body(buildTestSpec(drop, []))).toEqual({});

    const list = spec(
      [
        WEBHOOK(),
        node("split", "splitOut", { field: "body.items" }, "Split"),
        node("all", "aggregate", { as: "rows" }, "All"),
        node("use", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.rows[0].sku }}" }, "Use"),
      ],
      chain("hook", "split", "all", "use"),
    );
    expect(body(buildTestSpec(list, []))).toEqual({ items: [{ sku: "sample text" }, { sku: "sample text-2" }] });
    expect(runFlow(list).passed).toBe(true);
  });

  it("a tier-2 node's output is fillable: the path is added to its fake response", () => {
    const flow = spec(
      [
        MANUAL(),
        node("fetch", "httpRequest", { method: "GET", baseUrl: "YOUR_APP_URL", path: "/orders" }, "Fetch"),
        node("use", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.order.status }} {{ $node[\"Fetch\"].json.createdAt }}" }, "Use"),
      ],
      chain("start", "fetch", "use"),
    );
    expect(buildTestSpec(flow, []).cases[0]!.mocks.fetch).toEqual([{ order: { status: "active" }, createdAt: "2026-01-16T09:00:00.000Z" }]);
    expect(runFlow(flow).passed).toBe(true);
  });

  it("manual and schedule triggers are never filled; schedule gives n8n's output at SIM_NOW", () => {
    const flow = spec(
      [node("tick", "scheduleTrigger", { cron: "0 9 * * *" }, "Tick"), node("use", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json[\"Day of week\"] }}" }, "Use")],
      chain("tick", "use"),
    );
    const trigger = buildTestSpec(flow, []).cases[0]!.trigger as Record<string, unknown>;
    expect(trigger.timestamp).toBe("2026-01-15T09:00:00.000Z");
    expect(trigger["Day of week"]).toBe("Thursday");
    expect(runFlow(flow).passed).toBe(true);
    const manual = spec([MANUAL(), node("use", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.name }}" }, "Use")], chain("start", "use"));
    expect(buildTestSpec(manual, []).cases[0]!.trigger).toEqual({});
  });

  it("payload fields from the app's code are added to the webhook sample", () => {
    const flow = spec([WEBHOOK(), node("use", "noOp", {}, "Use")], chain("hook", "use"));
    const trigger = buildTestSpec(flow, [
      { location: "body", name: "fullName" },
      { location: "query", name: "page" },
    ]).cases[0]!.trigger as Record<string, Record<string, unknown>>;
    expect(trigger.body).toEqual({ fullName: "Alex Morgan" });
    expect(trigger.query).toEqual({ page: "sample text" });
  });
});

describe("buildTestSpec: values", () => {
  it.each([
    ["id", "sample-id-1"],
    ["orderId", "sample-id-1"],
    ["user_id", "sample-id-1"],
    ["isPaid", true],
    ["has_access", true],
    ["customer_email", "alex.morgan@example.com"],
    ["first_name", "Alex"],
    ["lastName", "Morgan"],
    ["display_name", "Alex Morgan"],
    ["phone", "+1 555 0100"],
    ["start_date", "2026-01-16"],
    ["birthday", "2026-01-16"],
    ["created_at", "2026-01-16T09:00:00.000Z"],
    ["sendTime", "2026-01-16T09:00:00.000Z"],
    ["total_amount", 42],
    ["qty", 42],
    ["verified", true],
    ["image_url", "https://example.com/sample"],
    ["order_status", "active"],
    ["api_token", "sample-value"],
    ["notes", "sample text"],
  ])("name %s → %j", (name, expected) => {
    expect(valueByName(name)).toEqual(expected);
  });

  it("usage beats names: gt makes a number, isTrue a boolean, equals the literal's type, dateTime a date", () => {
    const flow = spec(
      [
        WEBHOOK(),
        ifNode("check", [
          { left: "{{ $json.body.email }}", op: "gt", right: 3 },
          { left: "{{ $json.body.notes }}", op: "isTrue" },
          { left: "{{ $json.body.count }}", op: "equals", right: "many" },
        ]),
        node("when", "dateTime", { operation: "format", value: "{{ $json.body.label }}", format: "iso", as: "out" }, "When"),
      ],
      [{ from: "hook", to: "check" }, { from: "check", to: "when", output: 0 }],
    );
    const sample = body(buildTestSpec(flow, []));
    expect(sample.email).toBe(4); // number, then made true: 3 + 1
    expect(sample.notes).toBe(true);
    expect(sample.count).toBe("many");
    expect(sample.label).toBe("2026-01-15T09:00:00.000Z");
  });
});

describe("buildTestSpec: cases", () => {
  it("the base case satisfies every condition", () => {
    const flow = spec(
      [
        WEBHOOK(),
        ifNode("check", [
          { left: "{{ $json.body.plan }}", op: "equals", right: "pro" },
          { left: "{{ $json.body.tier }}", op: "notEquals", right: "free" },
          { left: "{{ $json.body.note }}", op: "contains", right: "vip" },
          { left: "{{ $json.body.tags }}", op: "notContains", right: "spam" },
          { left: "{{ $json.body.a }}", op: "gt", right: 10 },
        ]),
        ifNode("third", [{ left: "{{ $json.body.b }}", op: "gte", right: 10 }]),
        ifNode("second", [
          { left: "{{ $json.body.c }}", op: "lt", right: 10 },
          { left: "{{ $json.body.d }}", op: "lte", right: 10 },
          { left: "{{ $json.body.e }}", op: "exists" },
          { left: "{{ $json.body.f }}", op: "notExists" },
          { left: "{{ $json.body.g }}", op: "isFalse" },
        ]),
        node("done", "noOp", {}, "Done"),
      ],
      [
        { from: "hook", to: "check" },
        { from: "check", to: "second", output: 0 },
        { from: "second", to: "third", output: 0 },
        { from: "third", to: "done", output: 0 },
      ],
    );
    const testSpec = buildTestSpec(flow, []);
    expect(body(testSpec)).toMatchObject({ plan: "pro", tier: "free-other", note: "sample vip", tags: "sample text", a: 11, b: 10, c: 9, d: 10, e: "sample text", g: false });
    expect(body(testSpec)).not.toHaveProperty("f");
    const run = runFlow(flow);
    expect(run.cases[0]!.steps.find((step) => step.nodeKey === "done")!.status).toBe("passed");
  });

  it("targeted cases cover both if outputs and every switch output, including the fallback", () => {
    const flow = spec(
      [
        WEBHOOK(),
        ifNode("paid", [{ left: "{{ $json.body.status }}", op: "equals", right: "paid" }]),
        node("route", "switch", { value: "{{ $json.body.plan }}", cases: ["free", "pro", "team"], fallback: true }, "Route"),
        node("other", "noOp", {}, "Other"),
      ],
      [{ from: "hook", to: "paid" }, { from: "paid", to: "route", output: 0 }, { from: "paid", to: "other", output: 1 }],
    );
    const testSpec = buildTestSpec(flow, []);
    expect(testSpec.cases.map((item) => item.name)).toEqual([
      "Sample run",
      "Paid: false",
      "Route: pro",
      "Route: team",
      "Route: fallback",
    ]);
    expect(testSpec.cases.map((item) => item.id)).toEqual(["case-1", "case-2", "case-3", "case-4", "case-5"]);
    expect(body(testSpec, 4).plan).toBe("sample-other");
    const run = runFlow(flow);
    expect(run.coverage).toEqual({ covered: 6, total: 6 });
    expect(run.level).toBe("simulated");
  });

  it("or: the false case makes every condition false; filter removed is targeted", () => {
    const flow = spec(
      [
        WEBHOOK(),
        node(
          "keep",
          "filter",
          {
            conditions: [
              { left: "{{ $json.body.a }}", op: "gt", right: 5 },
              { left: "{{ $json.body.b }}", op: "isTrue" },
            ],
            combine: "or",
          },
          "Keep",
        ),
      ],
      chain("hook", "keep"),
    );
    const testSpec = buildTestSpec(flow, []);
    expect(testSpec.cases).toHaveLength(2);
    expect(body(testSpec, 1)).toMatchObject({ a: 4, b: false });
    expect(runFlow(flow).coverage).toEqual({ covered: 2, total: 2 });
  });

  it("a branch whose operands are not fillable stays uncovered with the fixed note; level valid", () => {
    const flow = spec(
      [
        MANUAL(),
        node("shape", "set", { fields: [{ name: "n", value: "5" }], keepOtherFields: false }, "Shape"),
        ifNode("check", [{ left: "{{ $json.n }}", op: "equals", right: "5" }]),
      ],
      chain("start", "shape", "check"),
    );
    const run = runFlow(flow);
    expect(run.caseCount).toBe(1);
    expect(run.passed).toBe(true);
    expect(run.level).toBe("valid");
    expect(run.branches.find((branch) => branch.output === 1)).toMatchObject({
      covered: false,
      note: "Flow Motion could not build sample data that takes this branch.",
    });
  });

  it("a targeted case that does not reach its branch gets the other note", () => {
    // The If sits behind a filter that only the base case passes.
    const flow = spec(
      [
        WEBHOOK(),
        node("gate", "filter", { conditions: [{ left: "{{ $json.body.ok }}", op: "isTrue" }], combine: "and" }, "Gate"),
        ifNode("check", [{ left: "{{ $json.body.ok }}", op: "isTrue" }]),
      ],
      chain("hook", "gate", "check"),
    );
    const run = runFlow(flow);
    expect(run.branches.find((branch) => branch.nodeKey === "check" && branch.output === 1)).toMatchObject({
      covered: false,
      note: "No test case reached this branch.",
    });
  });

  it("at most 12 cases", () => {
    const cases = ["a", "b", "c", "d", "e", "f"];
    const flow = spec(
      [
        WEBHOOK(),
        node("one", "switch", { value: "{{ $json.body.x }}", cases, fallback: true }, "One"),
        ...cases.map((value, index) => node(`two_${index}`, "switch", { value: "{{ $json.body.y }}", cases, fallback: true }, `Two ${index}`)),
      ],
      [{ from: "hook", to: "one" }, ...cases.map((_, index) => ({ from: "one", to: `two_${index}`, output: index }))],
    );
    const testSpec = buildTestSpec(flow, []);
    expect(testSpec.cases).toHaveLength(12);
    expect(testSpecSchema.safeParse(testSpec).success).toBe(true);
  });

  it("64 KB cap: cases are dropped from the end until the TestSpec fits", () => {
    const fields = Array.from({ length: 20 }, (_, index) => ({ name: `f${index}`, value: `{{ $json.body.field_${index}_text_${"x".repeat(40)} }}` }));
    const flow = spec(
      [
        WEBHOOK(),
        node("route", "switch", { value: "{{ $json.body.kind }}", cases: ["a", "b", "c", "d", "e", "f"], fallback: true }, "Route"),
        ...[0, 1, 2, 3, 4, 5, 6].map((index) => node(`set_${index}`, "set", { fields, keepOtherFields: false }, `Set ${index}`)),
      ],
      [{ from: "hook", to: "route" }, ...[0, 1, 2, 3, 4, 5, 6].map((index) => ({ from: "route", to: `set_${index}`, output: index }))],
    );
    const testSpec = buildTestSpec(flow, Array.from({ length: 50 }, (_, index) => ({ location: "body" as const, name: `app_field_${index}_${"y".repeat(50)}` })));
    expect(new TextEncoder().encode(JSON.stringify(testSpec)).length).toBeLessThanOrEqual(64 * 1024);
    expect(testSpec.cases.length).toBeGreaterThanOrEqual(1);
    expect(testSpecSchema.safeParse(testSpec).success).toBe(true);
  });

  it("deterministic: the same input gives a deep-equal TestSpec", () => {
    const flow = spec(
      [WEBHOOK(), ifNode("paid", [{ left: "{{ $json.body.total }}", op: "gte", right: 100 }]), node("ok", "noOp", {}, "Ok")],
      [{ from: "hook", to: "paid" }, { from: "paid", to: "ok", output: 0 }],
    );
    expect(buildTestSpec(flow, [{ location: "body", name: "total" }])).toEqual(buildTestSpec(flow, [{ location: "body", name: "total" }]));
  });
});

describe("buildTestSpec: deep paths degrade, never throw (R4-2)", () => {
  const deepNodes = (from: string) => ({
    nodes: [
      node("deep_fetch", "httpRequest", { method: "GET", baseUrl: "YOUR_APP_URL", path: "/rows" }, "Deep fetch"),
      node("deep_rows", "splitOut", { field: "items" }, "Deep rows"),
      node("deep_list", "splitOut", { field: "a.b.c.d.e.f" }, "Deep list"),
    ],
    edges: [...chain(from, "deep_fetch", "deep_rows", "deep_list")],
  });

  it("httpRequest → splitOut items → splitOut a.b.c.d.e.f builds a valid TestSpec and a run", () => {
    const deep = deepNodes("start");
    const flow = spec([MANUAL(), ...deep.nodes], deep.edges);
    const testSpec = buildTestSpec(flow, []);
    expect(testSpecSchema.safeParse(testSpec).success).toBe(true);
    expect(buildTestSpec(flow, [])).toEqual(testSpec);
    const run = runFlow(flow);
    expect(run.error).not.toBe("internal");
  });

  it.each(SPEC_NAMES)("%s with a deep-path branch builds a valid TestSpec", (name) => {
    const base = loadSpec(name);
    const trigger = base.nodes[0]!.key;
    const deep = deepNodes(trigger);
    const flow = spec(
      [...(base.nodes as Parameters<typeof spec>[0]), ...deep.nodes],
      [...(base.edges as Parameters<typeof spec>[1]), ...deep.edges],
    );
    const testSpec = buildTestSpec(flow, []);
    expect(testSpecSchema.safeParse(testSpec).success).toBe(true);
    expect(() => runFlow(flow)).not.toThrow();
  });
});
