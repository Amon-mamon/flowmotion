import { describe, expect, it } from "vitest";

import { compileFlow } from "@/lib/compiler";
import { checkFlowSpec } from "@/lib/flowspec";
import { computeRequiredCredentials } from "@/lib/flowspec/credentials";
import { buildTestRun, buildTestSpec, simulate } from "@/lib/simulator";
import type { FlowSpec, FlowSpecDraft } from "@/schemas/flowspec";
import { MAX_TESTRUN_BYTES, testRunSchema } from "@/schemas/test-run";

import { chain, MANUAL, node, runCase, runFlow, spec, stepOf, WEBHOOK } from "./helpers";

/**
 * Checks S1-S3, verdict and level, and the TestRun DTO (contract section 11
 * "Phase 4" B9 "Checks and BUG-1" and "TestRun").
 */

type Paths = { start: string; tomorrow: string; status: string; name: string };

/** The owner's BUG-1 flow (README-EXPORTED-N8N-BUGS.md): webhook → if → set → emailSend. */
function ownerNodes(p: Paths): FlowSpecDraft["nodes"] {
  return [
    WEBHOOK(),
    node(
      "starts_tomorrow",
      "if",
      {
        conditions: [
          { left: `{{ ${p.start} }}`, op: "equals", right: `{{ ${p.tomorrow} }}` },
          { left: `{{ ${p.status} }}`, op: "equals", right: "On Reservation" },
        ],
        combine: "and",
      },
      "Starts Tomorrow",
    ),
    node("reminder", "set", { fields: [{ name: "reminder_text", value: `{{ ${p.name} }} starts tomorrow` }], keepOtherFields: false }, "Build Reminder"),
    node("email", "emailSend", { from: "YOUR_FROM_EMAIL", to: "YOUR_TEAM_EMAIL", subject: "Reservation starts tomorrow", text: "{{ $json.reminder_text }}" }, "Email Team"),
  ];
}
const OWNER_EDGES = [
  { from: "hook", to: "starts_tomorrow" },
  { from: "starts_tomorrow", to: "reminder", output: 0 },
  { from: "reminder", to: "email" },
];

/** A FlowSpec without checkFlowSpec (to run a draft that F13 refuses). */
function unchecked(nodes: FlowSpecDraft["nodes"], edges: FlowSpecDraft["edges"]): FlowSpec {
  const draft: FlowSpecDraft = { version: 1, name: "Reservation reminder", description: "Emails the team when a reservation starts tomorrow.", nodes, edges };
  return { ...draft, requiredCredentials: computeRequiredCredentials(draft.nodes) };
}

describe("BUG-1 and check S1", () => {
  it("the owner's BUG-1 flow (root paths, bypassing F13) → S1 on the If step with the webhook sentence; case failed; level valid", () => {
    const flow = unchecked(
      ownerNodes({ start: "$json.start_date", tomorrow: "$json.tomorrow_date", status: "$json.status", name: "$json.full_name" }),
      OWNER_EDGES,
    );
    expect(checkFlowSpec(flow, null).ok).toBe(false); // F13 refuses it statically
    const run = runFlow(flow);
    const step = stepOf(run, "starts_tomorrow");
    expect(step.status).toBe("failed");
    expect(step.problems).toEqual(
      expect.arrayContaining([
        { rule: "S1", severity: "error", text: "Reads $json.start_date but the data it receives has no such field. Webhook data is under $json.body." },
        { rule: "S1", severity: "error", text: "Reads $json.status but the data it receives has no such field. Webhook data is under $json.body." },
      ]),
    );
    expect(run.cases[0]!.passed).toBe(false);
    expect(run.passed).toBe(false);
    expect(run.level).toBe("valid");
    expect(run.problemCount).toBeGreaterThan(0);
  });

  it("the two-hop variant passes checkFlowSpec (F13 stops at the If) and fails S1 on the Set step", () => {
    const flow = spec(
      ownerNodes({ start: "$json.body.start_date", tomorrow: "$json.body.tomorrow_date", status: "$json.body.status", name: "$json.full_name" }),
      OWNER_EDGES,
    );
    const run = runFlow(flow);
    expect(stepOf(run, "starts_tomorrow").status).toBe("passed");
    expect(stepOf(run, "reminder")).toMatchObject({
      status: "failed",
      // The Set's input comes through the If (pass-through) from the webhook: the hint applies.
      problems: [{ rule: "S1", severity: "error", text: "Reads $json.full_name but the data it receives has no such field. Webhook data is under $json.body." }],
    });
    expect(run.passed).toBe(false);
  });

  it("the corrected flow passes with full coverage → simulated", () => {
    const flow = spec(
      ownerNodes({ start: "$json.body.start_date", tomorrow: "$json.body.tomorrow_date", status: "$json.body.status", name: "$json.body.full_name" }),
      OWNER_EDGES,
    );
    const run = runFlow(flow);
    expect(run).toMatchObject({ passed: true, level: "simulated", error: null, problemCount: 0, coverage: { covered: 2, total: 2 } });
    expect(stepOf(run, "email").action?.fields).toEqual([
      { name: "Subject", value: "Reservation starts tomorrow" },
      { name: "Text", value: "Alex Morgan starts tomorrow" },
    ]);
  });

  it("S1 without the webhook sentence after a non-pass-through node, and for a $node that has not run", () => {
    const flow = spec(
      [
        MANUAL(),
        node("shape", "set", { fields: [{ name: "a", value: "1" }], keepOtherFields: false }, "Shape"),
        node("use", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.b }}" }, "Use"),
      ],
      chain("start", "shape", "use"),
    );
    expect(stepOf(runFlow(flow), "use").problems).toEqual([
      { rule: "S1", severity: "error", text: "Reads $json.b but the data it receives has no such field." },
    ]);
  });

  it("exists / notExists on a missing field gives no S1", () => {
    const flow = spec(
      [
        MANUAL(),
        node("shape", "set", { fields: [{ name: "a", value: "1" }], keepOtherFields: false }, "Shape"),
        node("check", "if", { conditions: [{ left: "{{ $json.missing }}", op: "exists" }], combine: "and" }, "Check"),
        node("check2", "if", { conditions: [{ left: "{{ $json.missing }}", op: "notExists" }], combine: "and" }, "Check2"),
      ],
      [...chain("start", "shape", "check"), { from: "check", to: "check2", output: 1 }],
    );
    const run = runFlow(flow);
    expect(stepOf(run, "check").problems).toEqual([]);
    expect(stepOf(run, "check2").problems).toEqual([]);
    expect(run.passed).toBe(true);
  });
});

describe("check S2 (warning) and S3", () => {
  const nameFlow = () =>
    spec(
      [WEBHOOK(), node("use", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "Hi {{ $json.body.full_name }}" }, "Use")],
      chain("hook", "use"),
    );

  it("S2: body.full_name with the app field fullName is a warning; the case still passes", () => {
    const run = runFlow(nameFlow(), [{ location: "body", name: "fullName" }]);
    expect(stepOf(run, "use")).toMatchObject({
      status: "passed",
      problems: [{ rule: "S2", severity: "warning", text: "Reads body.full_name, but your app's code uses fullName." }],
    });
    expect(run).toMatchObject({ passed: true, warningCount: 1, problemCount: 0 });
  });

  it("S2 negatives: no app fields for that location, or the exact name exists", () => {
    expect(stepOf(runFlow(nameFlow()), "use").problems).toEqual([]);
    expect(stepOf(runFlow(nameFlow(), [{ location: "query", name: "fullName" }]), "use").problems).toEqual([]);
    expect(stepOf(runFlow(nameFlow(), [{ location: "body", name: "full_name" }, { location: "body", name: "fullName" }]), "use").problems).toEqual([]);
  });

  it("S3: gt on text set by a Set node", () => {
    const flow = spec(
      [
        MANUAL(),
        node("shape", "set", { fields: [{ name: "total", value: "lots" }], keepOtherFields: false }, "Shape"),
        node("big", "if", { conditions: [{ left: "{{ $json.total }}", op: "gt", right: 100 }], combine: "and" }, "Big"),
        node("after", "noOp", {}, "After"),
      ],
      [...chain("start", "shape", "big"), { from: "big", to: "after", output: 0 }],
    );
    const run = runFlow(flow);
    expect(stepOf(run, "big")).toMatchObject({
      status: "failed",
      problems: [{ rule: "S3", severity: "error", text: "Compares $json.total as a number, but its value is text." }],
    });
    expect(stepOf(run, "after").status).toBe("not_reached");
    expect(run.passed).toBe(false);
  });

  it("S3 negatives: numeric text converts for gt; \"true\" converts for isTrue", () => {
    const flow = spec(
      [
        MANUAL(),
        node("shape", "set", { fields: [{ name: "total", value: "150" }, { name: "ok", value: "true" }], keepOtherFields: false }, "Shape"),
        node("big", "if", { conditions: [{ left: "{{ $json.total }}", op: "gt", right: 100 }, { left: "{{ $json.ok }}", op: "isTrue" }], combine: "and" }, "Big"),
      ],
      chain("start", "shape", "big"),
    );
    const run = runFlow(flow);
    expect(stepOf(run, "big")).toMatchObject({ status: "passed", branchesTaken: ["true"], problems: [] });
  });

  it("placeholders and credentials are expected setup and action text, never problems", () => {
    const flow = spec(
      ownerNodes({ start: "$json.body.start_date", tomorrow: "$json.body.tomorrow_date", status: "$json.body.status", name: "$json.body.full_name" }),
      OWNER_EDGES,
    );
    const run = runFlow(flow);
    expect(run.expectedSetup).toEqual({ credentials: ["SMTP"], placeholders: ["YOUR_FROM_EMAIL", "YOUR_TEAM_EMAIL"] });
    expect(stepOf(run, "email").action?.text).toBe("Would send an email from YOUR_FROM_EMAIL to YOUR_TEAM_EMAIL");
    expect(run.cases.flatMap((item) => item.steps).every((step) => step.problems.length === 0)).toBe(true);
  });
});

describe("TestRun DTO", () => {
  it("a planted secret-shaped string in a mock value comes out redacted and is counted", () => {
    const flow = spec(
      [
        MANUAL(),
        node("fetch", "httpRequest", { method: "GET", baseUrl: "YOUR_APP_URL", path: "/x" }, "Fetch"),
        node("use", "slack", { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.note }}" }, "Use"),
      ],
      chain("start", "fetch", "use"),
    );
    const planted = `sk-ant-api03-${"A".repeat(90)}AA`;
    const testSpec = { version: 1 as const, payloadFields: [], cases: [{ id: "case-1", name: "Sample run", target: null, trigger: {}, mocks: { fetch: [{ note: planted }] } }] };
    const result = simulate(flow, testSpec);
    const built = buildTestRun({ spec: flow, testSpec, result, checklist: compileFlow(flow).checklist, source: "user" });
    expect(built.redacted).toBeGreaterThan(0);
    expect(JSON.stringify(built.run)).not.toContain(planted);
    expect(JSON.stringify(built.run)).toContain("[REDACTED]");
  });

  it("the 512 KB cap drops input previews, then output previews, from the last case backwards; the result parses", () => {
    const long = "x".repeat(190);
    const fields = Array.from({ length: 20 }, (_, index) => ({ name: `f${index}`, value: long }));
    const steps = Array.from({ length: 38 }, (_, index) => node(`s${index}`, "set", { fields, keepOtherFields: true }, `S${index}`));
    const keys = steps.map((item) => item.key);
    const flow = spec(
      [WEBHOOK(), node("route", "switch", { value: "{{ $json.body.k }}", cases: ["a", "b", "c", "d", "e", "f"], fallback: true }, "Route"), ...steps],
      [{ from: "hook", to: "route" }, ...[0, 1, 2, 3, 4, 5, 6].map((output) => ({ from: "route", to: "s0", output })), ...chain(...keys)],
    );
    const testSpec = buildTestSpec(flow, []);
    const result = simulate(flow, testSpec);
    const built = buildTestRun({ spec: flow, testSpec, result, checklist: compileFlow(flow).checklist, source: "generation" });
    const size = new TextEncoder().encode(JSON.stringify(built.run)).length;
    expect(size).toBeLessThanOrEqual(MAX_TESTRUN_BYTES);
    const last = built.run.cases[built.run.cases.length - 1]!;
    const first = built.run.cases[0]!;
    expect(last.steps.at(-1)!.input).toBeNull();
    expect(first.steps.find((step) => step.nodeKey === "s0")!.input).not.toBeNull();
    expect(testRunSchema.safeParse({ ...built.run, id: "00000000-0000-4000-8000-000000000001", createdAt: "2026-12-04T10:00:00.000Z" }).success).toBe(true);
  });

  it("deterministic: buildTestSpec + simulate + buildTestRun twice give deep-equal runs", () => {
    const flow = spec(
      ownerNodes({ start: "$json.body.start_date", tomorrow: "$json.body.tomorrow_date", status: "$json.body.status", name: "$json.body.full_name" }),
      OWNER_EDGES,
    );
    expect(runFlow(flow)).toEqual(runFlow(flow));
  });

  it("a run error makes the run fail without a failed case; level valid", () => {
    const flow = spec([MANUAL(), node("split", "splitOut", { field: "rows" }, "Split")], chain("start", "split"));
    const run = runCase(flow, { rows: Array.from({ length: 1001 }, () => 1) });
    expect(run).toMatchObject({ error: "limit", passed: false, level: "valid", failedCaseCount: 0 });
  });
});
