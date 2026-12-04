import { describe, expect, it } from "vitest";

import { compileFlow } from "@/lib/compiler";
import { buildTestRun, buildTestSpec, createDeadline, simulate } from "@/lib/simulator";
import { evaluateValue } from "@/lib/simulator/evaluate";
import { MAX_EXPRESSION_TEXT, MAX_RUN_MS, SimulationLimitError } from "@/lib/simulator/version";
import { Redactor } from "@/lib/simulator/result";
import { testRunSchema, type TestSpec } from "@/schemas/test-run";

import { chain, MANUAL, node, spec, WEBHOOK } from "./helpers";

/**
 * Phase 4 security review S4-1 (one shared time budget for building the
 * TestSpec and running it), S4-2 (expression results and per-item work are
 * bounded), S4-3 (redaction before truncation).
 */

type Draft = Parameters<typeof spec>[0];
type Edges = Parameters<typeof spec>[1];

/** 11 fan-out / fan-in "diamonds" of noOps after `from`: the last node runs 2^11 times. */
function diamonds(from: string, levels: number): { nodes: Draft; edges: Edges; last: string } {
  const nodes: Draft = [];
  const edges: Edges = [];
  let hub = from;
  for (let level = 1; level <= levels; level += 1) {
    const [l, r, h] = [`l${level}`, `r${level}`, `h${level}`];
    nodes.push(node(l, "noOp", {}, `L${level}`), node(r, "noOp", {}, `R${level}`), node(h, "noOp", {}, `H${level}`));
    edges.push({ from: hub, to: l }, { from: hub, to: r }, { from: l, to: h }, { from: r, to: h });
    hub = h;
  }
  return { nodes, edges, last: hub };
}

const ref = (label: string, field: string) => `{{ $node["${label}"].json.${field} }}`;

/** The reviewer's reproduced worst case (S4-1): 40 nodes, passes checkFlowSpec. */
function worstCase() {
  const big = Array.from({ length: 3 }, (_, index) => ({ name: `f${index + 1}`, value: "{{ $json.s }}".repeat(153) }));
  const d = diamonds("small", 11);
  const conditions = Array.from({ length: 5 }, () => ({ left: ref("Big", "f1").repeat(76), op: "contains", right: "zzz" }));
  return spec(
    [
      MANUAL(),
      node("seed", "set", { fields: [{ name: "s", value: "x".repeat(1990) }], keepOtherFields: false }, "Seed"),
      node("big", "set", { fields: big, keepOtherFields: false }, "Big"),
      node("small", "set", { fields: [{ name: "a", value: "x" }], keepOtherFields: false }, "Small"),
      ...d.nodes,
      node("gate", "if", { conditions, combine: "and" }, "Gate"),
      node("yes", "noOp", {}, "Yes"),
      node("no", "noOp", {}, "No"),
    ],
    [
      ...chain("start", "seed", "big", "small"),
      ...d.edges,
      { from: d.last, to: "gate" },
      { from: "gate", to: "yes" },
      { from: "gate", to: "no", output: 1 },
    ],
  );
}

const oneCase = (trigger: Record<string, unknown>, mocks: Record<string, unknown[]> = {}): TestSpec =>
  ({ version: 1, payloadFields: [], cases: [{ id: "case-1", name: "Sample run", target: null, trigger, mocks }] }) as TestSpec;

describe("S4-1: one shared time budget for building and running", () => {
  it("a 40-node worst-case FlowSpec builds and runs within the total budget and reports limit", () => {
    const flow = worstCase();
    expect(flow.nodes).toHaveLength(40);
    const started = Date.now();
    const deadline = createDeadline(() => Date.now());
    const testSpec = buildTestSpec(flow, [], { deadline });
    const result = simulate(flow, testSpec, { deadline });
    const elapsed = Date.now() - started;
    expect(result.error).toBe("limit");
    expect(elapsed).toBeLessThan(MAX_RUN_MS * 2);
  }, 60_000);

  it("the builder's internal runs use the shared deadline; when it is spent the builder stops and the run reports limit", () => {
    const flow = spec(
      [
        WEBHOOK(),
        node("a", "if", { conditions: [{ left: "{{ $json.body.n }}", op: "gt", right: 3 }], combine: "and" }, "A"),
        node("b", "if", { conditions: [{ left: "{{ $json.body.m }}", op: "equals", right: "x" }], combine: "and" }, "B"),
      ],
      [...chain("hook", "a"), { from: "a", to: "b", output: 1 }],
    );
    let now = 0;
    const deadline = createDeadline(() => (now += 1000));
    const testSpec = buildTestSpec(flow, [], { deadline });
    expect(deadline.expired()).toBe(true);
    expect(testSpec.cases.length).toBeGreaterThanOrEqual(1);
    expect(testSpec.cases.length).toBeLessThan(buildTestSpec(flow, []).cases.length);
    expect(simulate(flow, testSpec, { deadline }).error).toBe("limit");
  });
});

describe("S4-2: expression results and per-item work are bounded", () => {
  it("an expression result over 64 KB is a limit, never a huge string", () => {
    const chunk = "y".repeat(64 * 1024 - 100);
    const scope = { json: {}, node: () => ({ f: chunk }) };
    expect(() => evaluateValue(ref("Mid", "f").repeat(76), scope)).toThrow(SimulationLimitError);
    expect(MAX_EXPRESSION_TEXT).toBe(64 * 1024);
  });

  it("produced text counts against the 2 MB budget of the case", () => {
    let charged = 0;
    const scope = { json: { s: "z".repeat(1000) }, node: () => undefined, charge: (n: number) => (charged += n) };
    evaluateValue("{{ $json.s }}-{{ $json.s }}", scope);
    expect(charged).toBe(2001);
  });

  const amplifier = (target: "gate" | "amp") => {
    const d = diamonds("small", 8);
    const amp = Array.from({ length: 20 }, (_, index) => ({ name: `g${index}`, value: ref("Mid", "f").repeat(76) }));
    const conditions = Array.from({ length: 5 }, () => ({ left: ref("Mid", "f").repeat(76), op: "contains", right: "zzz" }));
    return spec(
      [
        MANUAL(),
        node("seed", "set", { fields: [{ name: "s", value: "x".repeat(1990) }], keepOtherFields: false }, "Seed"),
        node("mid", "set", { fields: [{ name: "f", value: "{{ $json.s }}".repeat(32) }], keepOtherFields: false }, "Mid"),
        node("small", "set", { fields: [{ name: "a", value: "x" }], keepOtherFields: false }, "Small"),
        ...d.nodes,
        target === "gate"
          ? node("gate", "if", { conditions, combine: "and" }, "Gate")
          : node("amp", "set", { fields: amp, keepOtherFields: false }, "Amp"),
      ],
      [...chain("start", "seed", "mid", "small"), ...d.edges, { from: d.last, to: target }],
    );
  };

  it("an If amplifying $node references (run 256 times) stops with limit at once, not at the 5 s clock", () => {
    const started = Date.now();
    const result = simulate(amplifier("gate"), oneCase({}), { clock: () => Date.now() });
    expect(result.error).toBe("limit");
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it("a Set node amplifying $node references stops with limit and never holds a huge value", () => {
    const before = process.memoryUsage().heapUsed;
    const result = simulate(amplifier("amp"), oneCase({}), { clock: () => Date.now() });
    expect(result.error).toBe("limit");
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(48 * 1024 * 1024);
    const amp = result.cases[0]!.steps.get("amp");
    expect(JSON.stringify(amp?.firstOutput ?? null).length).toBeLessThan(2 * 1024 * 1024);
  });

  it("the time limit is checked inside a node's per-item loop, not only between node runs", () => {
    const flow = spec(
      [
        MANUAL(),
        node("split", "splitOut", { field: "rows" }, "Split"),
        node("shape", "set", { fields: [{ name: "v", value: "{{ $json.n }}-x" }], keepOtherFields: false }, "Shape"),
      ],
      chain("start", "split", "shape"),
    );
    const rows = Array.from({ length: 1000 }, (_, n) => ({ n }));
    let calls = 0;
    const clock = () => ((calls += 1) > 50 ? 1_000_000 : 0);
    const result = simulate(flow, oneCase({ rows }), { clock });
    expect(result.error).toBe("limit");
  });
});

describe("S4-3: redaction happens before truncation", () => {
  const planted = `sk-ant-api03-${"A".repeat(90)}AA`;

  it("a secret straddling the 1,000-character preview cut is redacted, not shown in part", () => {
    const probe = JSON.stringify({ pad: "", note: planted }, null, 2).indexOf("sk-ant");
    const trigger = { pad: "x".repeat(1000 - 12 - probe), note: planted };
    const flow = spec([MANUAL(), node("pass", "noOp", {}, "Pass")], chain("start", "pass"));
    const testSpec = oneCase(trigger);
    const built = buildTestRun({ spec: flow, testSpec, result: simulate(flow, testSpec), checklist: compileFlow(flow).checklist, source: "user" });
    const preview = built.run.cases[0]!.trigger;
    expect(preview.truncated).toBe(true);
    expect(preview.text.length).toBeLessThanOrEqual(1000);
    expect(preview.text).not.toContain("sk-ant-api03");
    expect(built.redacted).toBeGreaterThan(0);
  });

  it("a secret straddling the 300-character action field cut is redacted", () => {
    const flow = spec(
      [MANUAL(), node("tell", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.pad }} {{ $json.note }}" }, "Tell")],
      chain("start", "tell"),
    );
    const testSpec = oneCase({ pad: "p".repeat(287), note: planted });
    const built = buildTestRun({ spec: flow, testSpec, result: simulate(flow, testSpec), checklist: compileFlow(flow).checklist, source: "user" });
    const action = built.run.cases[0]!.steps.find((step) => step.nodeKey === "tell")!.action!;
    expect(action.fields[0]!.value.length).toBeLessThanOrEqual(300);
    expect(JSON.stringify(action)).not.toContain("sk-ant-api03");
  });
});

describe("R4-4: building the run degrades, never throws", () => {
  it("still over 512 KB after the previews: action fields, then trailing cases go; counts follow; it parses", () => {
    const long = (index: number, field: number) =>
      Array.from({ length: 6 }, (_, part) => `p${index}x${field}x${part}`.padEnd(60, "q")).join(".");
    const sets = Array.from({ length: 39 }, (_, index) =>
      node(
        `s${index}`,
        "set",
        { fields: Array.from({ length: 10 }, (_, field) => ({ name: `f${field}`, value: `{{ $json.${long(index, field)} }}` })), keepOtherFields: false },
        `S${index}`,
      ),
    );
    const flow = spec([MANUAL(), ...sets], chain("start", ...sets.map((item) => item.key)));
    const testSpec = {
      version: 1,
      payloadFields: [],
      cases: Array.from({ length: 12 }, (_, index) => ({ id: `case-${index + 1}`, name: "Sample run", target: null, trigger: {}, mocks: {} })),
    } as TestSpec;
    const result = simulate(flow, testSpec);
    const built = buildTestRun({ spec: flow, testSpec, result, checklist: compileFlow(flow).checklist, source: "user" });
    expect(built.droppedCases).toBeGreaterThan(0);
    expect(built.run.caseCount).toBe(12 - built.droppedCases);
    expect(built.run.failedCaseCount).toBe(built.run.caseCount);
    expect(built.run.passed).toBe(false);
    expect(new TextEncoder().encode(JSON.stringify(built.run)).length).toBeLessThanOrEqual(512 * 1024);
    expect(testRunSchema.safeParse({ ...built.run, id: "00000000-0000-4000-8000-000000000001", createdAt: "2026-12-04T10:00:00.000Z" }).success).toBe(true);
  });

  it("a redaction that does not fit the cap is cut to the cap", () => {
    const redactor = new Redactor();
    const cut = redactor.cut("postgres://u:pw1@h/db", 5);
    expect(cut.text.length).toBeLessThanOrEqual(5);
    expect(cut.text).not.toContain("pw1");
    const boundary = redactor.cut(`${"x".repeat(990)} postgres://user:pw1@db.internal/app`, 1000);
    expect(boundary.text.length).toBeLessThanOrEqual(1000);
    expect(boundary.text).not.toContain("postgres");
    expect(redactor.count).toBeGreaterThan(0);
  });
});
