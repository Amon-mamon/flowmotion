// @vitest-environment node
/**
 * Phase 4 generation (contract section 11 "Phase 4" G1-G5, D-103, D-104):
 * the `simulate` step, S1 / S3 feedback inside the 3-call cap, the fallback
 * to the last validator-passing draft, and `persist` writing `test_spec` and
 * one `generation` test run.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const inject = vi.hoisted(() => ({
  validator: [] as ({ ok: true } | { ok: false; errors: { rule: number; nodeName?: string }[] })[],
}));

vi.mock("@/lib/validator", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/validator")>();
  return {
    ...real,
    validateWorkflow: (workflow: unknown, checklist: unknown) => inject.validator.shift() ?? real.validateWorkflow(workflow, checklist),
  };
});

import { ModelProviderError } from "@/lib/analysis/model/types";
import { createFakeGenerationModel } from "@/lib/generation/fake";
import { parseFlowSpecDraft } from "@/lib/generation/parse";
import { buildGenerationPrompt, FEEDBACK_HINTS } from "@/lib/generation/prompt";
import { generateStateSchema, type WorkerDeps } from "@/lib/jobs/types";
import { runOnce } from "@/lib/jobs/worker";
import { checkFlowSpec } from "@/lib/flowspec";
import { flowSpecDraftSchema, flowSpecSchema } from "@/schemas/flowspec";
import { testRunSchema, testSpecSchema } from "@/schemas/test-run";

import { FakeClock, FakeGitHub, FakeWorkerDb, sha } from "./fakes";
import { n8nPlatform } from "@/lib/platforms/n8n";

type Paths = { status: string; name: string };

function draft(p: Paths, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    name: "Reservation reminder",
    description: "Posts to the team when a reservation is confirmed.",
    nodes: [
      { key: "hook", nodeType: "n8n-nodes-base.webhook", label: "Webhook", params: { path: "reservation", method: "POST", respond: "immediately" } },
      {
        key: "confirmed",
        nodeType: "n8n-nodes-base.if",
        label: "Is Confirmed",
        params: { conditions: [{ left: `{{ ${p.status} }}`, op: "equals", right: "On Reservation" }], combine: "and" },
      },
      {
        key: "reminder",
        nodeType: "n8n-nodes-base.set",
        label: "Build Reminder",
        params: { fields: [{ name: "text", value: `Reservation for {{ ${p.name} }}` }], keepOtherFields: false },
      },
      { key: "notify", nodeType: "n8n-nodes-base.slack", label: "Notify Team", params: { channel: "YOUR_SLACK_CHANNEL", text: "{{ $json.text }}" } },
    ],
    edges: [
      { from: "hook", to: "confirmed" },
      { from: "confirmed", to: "reminder", output: 0 },
      { from: "reminder", to: "notify" },
    ],
    ...extra,
  });
}

/** Passes F13 (the If reads body) but the Set reads a root field: S1 on node 3. */
const S1_DRAFT = draft({ status: "$json.body.status", name: "$json.full_name" });
const GOOD_DRAFT = draft({ status: "$json.body.status", name: "$json.body.full_name" });
/** The If reads executionMode (present, but not fillable): its false branch stays uncovered, no errors. */
const UNCOVERED_DRAFT = draft({ status: "$json.executionMode", name: "$json.body.full_name" }).replace(
  '"right":"On Reservation"',
  '"right":"production"',
);

function setup(script: (string | Error)[]) {
  const clock = new FakeClock();
  const db = new FakeWorkerDb(clock);
  db.seedGeneration({ sourceFiles: [], triggerKind: "webhook" });
  const model = createFakeGenerationModel({ script });
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  const deps: WorkerDeps = {
    db,
    github: new FakeGitHub({}),
    model,
    now: clock.now,
    workerId: "w",
    log: (event, fields) => logs.push({ event, fields }),
  };
  return { db, deps, model, logs, clock };
}

async function drain(deps: WorkerDeps, db: FakeWorkerDb, clock: FakeClock) {
  const steps: string[] = [];
  for (let i = 0; i < 60 && db.job.status !== "done" && db.job.status !== "failed"; i += 1) {
    steps.push(db.job.step);
    const result = await runOnce(deps);
    if (result.outcome === "idle" || result.outcome === "retry") clock.advance(600_000);
  }
  return steps;
}

beforeEach(() => {
  inject.validator = [];
});

describe("generation job: simulate step (Phase 4)", () => {
  it("valid draft → ready, test_spec set, one generation run at simulated; the steps include simulate", async () => {
    const { db, deps, model, clock } = setup([GOOD_DRAFT]);
    const steps = await drain(deps, db, clock);
    expect(steps).toEqual(["context", "ai", "compile", "validate", "simulate", "persist"]);
    expect(db.flow.status).toBe("ready");
    expect(model.calls).toHaveLength(1);
    expect(testSpecSchema.safeParse(db.flow.test_spec).success).toBe(true);
    expect(db.testRuns).toHaveLength(1);
    const row = db.testRuns[0]!;
    expect(row).toMatchObject({ source: "generation", level: "simulated", passed: true, simulatorVersion: "1" });
    const run = testRunSchema.parse({ ...(row.results as object), id: "00000000-0000-4000-8000-000000000001", createdAt: "2026-12-04T10:00:00.000Z", level: row.level, passed: row.passed, source: row.source, simulatorVersion: row.simulatorVersion });
    expect(run.coverage).toEqual({ covered: 2, total: 2 });
    // results never repeat the column fields
    expect(Object.keys(row.results as object)).not.toEqual(expect.arrayContaining(["level"]));
  });

  it("an S1 draft then a fixed one → 2 calls; feedback S1 with the node position and the fixed hint; no model text", async () => {
    const { db, deps, model, clock, logs } = setup([S1_DRAFT, GOOD_DRAFT]);
    await drain(deps, db, clock);
    expect(db.flow.status).toBe("ready");
    expect(model.calls).toHaveLength(2);
    const second = model.calls[1]!.prompt;
    expect(second).toContain(`- S1 (node 3): ${FEEDBACK_HINTS.S1}`);
    expect(second).not.toContain("full_name but");
    expect(logs.find((line) => line.event === "flow.simulation_failed")?.fields).toMatchObject({ rules: "S1", nodes: "3" });
    expect(db.testRuns.map((row) => row.level)).toEqual(["simulated"]);
  });

  it("three S1 drafts → ready at Valid with a failing run, exactly 3 calls", async () => {
    const { db, deps, model, clock } = setup([S1_DRAFT, S1_DRAFT, S1_DRAFT]);
    await drain(deps, db, clock);
    expect(model.calls).toHaveLength(3);
    expect(db.flow.status).toBe("ready");
    expect(db.testRuns).toHaveLength(1);
    expect(db.testRuns[0]).toMatchObject({ level: "valid", passed: false, source: "generation" });
    expect(JSON.stringify(flowSpecSchema.parse(db.flow.flow_spec))).toContain("$json.full_name");
  });

  it("draft 2 passes validate but fails S1, draft 3 fails the validator → ready from draft 2 with a failing run, 3 calls", async () => {
    const third = draft({ status: "$json.body.status", name: "$json.body.third_name" });
    const { db, deps, model, clock } = setup(["not json", S1_DRAFT, third]);
    // Only the third draft's validate fails.
    let validates = 0;
    const original = deps.log;
    deps.log = (event, fields) => {
      if (event === "job.advanced" && fields.to === "validate") {
        validates += 1;
        if (validates === 2) inject.validator.push({ ok: false, errors: [{ rule: 8 }] });
      }
      original?.(event, fields);
    };
    await drain(deps, db, clock);
    expect(model.calls).toHaveLength(3);
    expect(db.flow.status).toBe("ready");
    const stored = JSON.stringify(db.flow.flow_spec);
    expect(stored).toContain("$json.full_name");
    expect(stored).not.toContain("third_name");
    expect(db.testRuns[0]).toMatchObject({ passed: false, level: "valid" });
  });

  it("a non-retryable provider failure on call 3 with bestValid → ready from bestValid", async () => {
    const { db, deps, model, clock, logs } = setup([S1_DRAFT, S1_DRAFT, new ModelProviderError("http", 401, false)]);
    await drain(deps, db, clock);
    expect(model.calls).toHaveLength(3);
    expect(db.flow.status).toBe("ready");
    expect(logs.some((line) => line.event === "generate.fallback" && line.fields.code === "AI_UNAVAILABLE")).toBe(true);
    expect(db.testRuns[0]).toMatchObject({ passed: false });
  });

  it("no bestValid → GENERATION_EXHAUSTED as before", async () => {
    const { db, deps, model, clock } = setup(["no json", "no json", "no json"]);
    await drain(deps, db, clock);
    expect(model.calls).toHaveLength(3);
    expect(db.flow).toMatchObject({ status: "failed", error_code: "GENERATION_EXHAUSTED" });
    expect(db.testRuns).toHaveLength(0);
  });

  it("finalDraft never sends the job back to ai", async () => {
    const { db, deps, clock } = setup([]);
    const checked = checkFlowSpec(flowSpecDraftSchema.parse(JSON.parse(S1_DRAFT)), null);
    if (!checked.ok) throw new Error("fixture must pass");
    db.job.step = "ai";
    db.job.state = { modelCalls: 3, bestValid: checked.spec };
    const steps = await drain(deps, db, clock);
    expect(steps).toEqual(["ai", "compile", "validate", "simulate", "persist"]);
    expect(db.flow.status).toBe("ready");
    expect(db.testRuns[0]).toMatchObject({ passed: false });
  });

  it("uncovered branches only → no feedback, passed = true, level valid", async () => {
    const { db, deps, model, clock, logs } = setup([UNCOVERED_DRAFT]);
    await drain(deps, db, clock);
    expect(model.calls).toHaveLength(1);
    expect(logs.some((line) => line.event === "flow.simulation_failed")).toBe(false);
    expect(db.testRuns[0]).toMatchObject({ passed: true, level: "valid" });
  });

  it("a tampered state.testSpec → INTERNAL at persist", async () => {
    const { db, deps, clock, logs } = setup([GOOD_DRAFT]);
    for (let i = 0; i < 20 && db.job.step !== "persist"; i += 1) await runOnce(deps);
    const state = generateStateSchema.parse(db.job.state);
    state.testSpec!.cases[0]!.name = "Tampered";
    db.job.state = state;
    await drain(deps, db, clock);
    expect(db.flow).toMatchObject({ status: "failed", error_code: "INTERNAL" });
    expect(logs.some((line) => line.event === "flow.persist_mismatch")).toBe(true);
    expect(db.testRuns).toHaveLength(0);
  });

  it("S4-1: persist cut short by the 5 s budget keeps the verified prefix of the TestSpec and stores a limit run", async () => {
    const { db, deps, clock, logs } = setup([GOOD_DRAFT]);
    for (let i = 0; i < 20 && db.job.step !== "persist"; i += 1) await runOnce(deps);
    const stored = generateStateSchema.parse(db.job.state).testSpec!;
    expect(stored.cases.length).toBeGreaterThan(1);
    // Every clock read is 1.5 s later: the shared budget runs out while the TestSpec is rebuilt.
    deps.now = () => {
      clock.advance(1500);
      return clock.now();
    };
    await drain(deps, db, clock);
    expect(db.flow.status).toBe("ready");
    expect(logs.some((line) => line.event === "flow.persist_mismatch")).toBe(false);
    const kept = testSpecSchema.parse(db.flow.test_spec);
    expect(kept.cases.length).toBeLessThan(stored.cases.length);
    expect(kept.cases).toEqual(stored.cases.slice(0, kept.cases.length));
    expect(db.testRuns).toHaveLength(1);
    expect((db.testRuns[0]!.results as { error: string | null }).error).toBe("limit");
  });

  it("S4-1: a tampered TestSpec is still refused when persist runs out of time", async () => {
    const { db, deps, clock } = setup([GOOD_DRAFT]);
    for (let i = 0; i < 20 && db.job.step !== "persist"; i += 1) await runOnce(deps);
    const state = generateStateSchema.parse(db.job.state);
    state.testSpec!.cases[0]!.name = "Tampered";
    db.job.state = state;
    deps.now = () => {
      clock.advance(1500);
      return clock.now();
    };
    await drain(deps, db, clock);
    expect(db.flow).toMatchObject({ status: "failed", error_code: "INTERNAL" });
    expect(db.testRuns).toHaveLength(0);
  });

  it("a job at persist from before Phase 4 (no testSpec) simulates first, then persists", async () => {
    const { db, deps, clock } = setup([GOOD_DRAFT]);
    for (let i = 0; i < 20 && db.job.step !== "persist"; i += 1) await runOnce(deps);
    const state = generateStateSchema.parse(db.job.state) as Record<string, unknown>;
    delete state.testSpec;
    delete state.payloadFields;
    delete state.finalDraft;
    delete state.bestValid;
    db.job.state = state;
    expect(generateStateSchema.safeParse(db.job.state).success).toBe(true);
    const steps = await drain(deps, db, clock);
    expect(steps).toEqual(["persist", "simulate", "persist"]);
    expect(db.flow.status).toBe("ready");
  });

  it("R4-2: a deep-path flow (httpRequest → splitOut → splitOut a.b.c.d.e.f) ends ready, never INTERNAL", async () => {
    const deep = JSON.stringify({
      version: 1,
      name: "Deep rows",
      description: "Reads nested rows from the app.",
      nodes: [
        { key: "hook", nodeType: "n8n-nodes-base.webhook", label: "Webhook", params: { path: "rows", method: "POST", respond: "immediately" } },
        { key: "fetch", nodeType: "n8n-nodes-base.httpRequest", label: "Fetch", params: { method: "GET", baseUrl: "YOUR_APP_URL", path: "/rows" } },
        { key: "rows", nodeType: "n8n-nodes-base.splitOut", label: "Rows", params: { field: "items" } },
        { key: "list", nodeType: "n8n-nodes-base.splitOut", label: "List", params: { field: "a.b.c.d.e.f" } },
      ],
      edges: [
        { from: "hook", to: "fetch" },
        { from: "fetch", to: "rows" },
        { from: "rows", to: "list" },
      ],
    });
    const { db, deps, clock } = setup([deep]);
    await drain(deps, db, clock);
    expect(db.flow.status).toBe("ready");
    expect(testSpecSchema.safeParse(db.flow.test_spec).success).toBe(true);
    expect(db.testRuns).toHaveLength(1);
  });

  it("R4-7: the run row is written only after the flow is ready; a failed insert leaves a ready flow without a run", async () => {
    const { db, deps, clock } = setup([GOOD_DRAFT]);
    const order: string[] = [];
    const update = db.updateGeneratingFlow.bind(db);
    const insert = db.insertTestRun.bind(db);
    db.updateGeneratingFlow = async (...args) => {
      order.push("update");
      return update(...args);
    };
    db.insertTestRun = async (...args) => {
      order.push("insert");
      return insert(...args);
    };
    await drain(deps, db, clock);
    expect(order.slice(-2)).toEqual(["update", "insert"]);
    expect(db.testRuns).toHaveLength(1);

    const failing = setup([GOOD_DRAFT]);
    failing.db.failTestRunInsert = true;
    await drain(failing.deps, failing.db, failing.clock);
    expect(failing.db.flow.status).toBe("ready");
    expect(failing.db.job.status).toBe("done");
    expect(failing.db.testRuns).toHaveLength(0);
  });


  it("G1: payload field names from the redacted snippets reach the TestSpec", async () => {
    const clock = new FakeClock();
    const db = new FakeWorkerDb(clock);
    db.seedGeneration({ sourceFiles: ["src/app/api/reservations/route.ts"], triggerKind: "webhook" });
    const github = new FakeGitHub({ "src/app/api/reservations/route.ts": "const { fullName, status } = await req.json();" });
    const deps: WorkerDeps = { db, github, model: createFakeGenerationModel({ script: [GOOD_DRAFT] }), now: clock.now, workerId: "w" };
    await runOnce(deps); // context
    const state = generateStateSchema.parse(db.job.state);
    expect(state.payloadFields).toEqual([
      { location: "body", name: "fullName" },
      { location: "body", name: "status" },
    ]);
    await drain(deps, db, clock);
    const testSpec = testSpecSchema.parse(db.flow.test_spec);
    expect(testSpec.payloadFields).toEqual(state.payloadFields);
    // S2: the flow reads body.full_name, the app sends fullName.
    expect(JSON.stringify(db.testRuns[0]!.results)).toContain("Reads body.full_name, but your app's code uses fullName.");
    void sha;
  });

  it("G2: a model response with tests parses and stores no tests; the prompt has no tests shape and holds the G2 sentence", async () => {
    const withTests = draft({ status: "$json.body.status", name: "$json.body.full_name" }, { tests: { cases: [{ anything: true }] } });
    const { db, deps, clock, model } = setup([withTests]);
    await drain(deps, db, clock);
    expect(db.flow.status).toBe("ready");
    expect(model.calls).toHaveLength(1); // the draft with tests is accepted, not refused
    const parsed = parseFlowSpecDraft(withTests, [], n8nPlatform);
    expect(parsed.ok && !("tests" in parsed.spec)).toBe(true);
    expect(db.flow.flow_spec).not.toHaveProperty("tests");
    const built = buildGenerationPrompt({
      recommendation: {
        title: "t",
        description: "d",
        trigger_kind: "webhook",
        node_types: [],
        required_credentials: [],
        rationale: "r",
        source_files: [],
        category: null,
        how_it_works: null,
      },
      signals: [],
      snippets: [],
      feedback: [],
      platform: n8nPlatform,
    });
    const text = `${built.system}\n${built.prompt}`;
    expect(text).not.toContain('"tests"');
    expect(text).not.toContain("F11");
    expect(text).toContain(
      "Every field a step reads must exist on the data that step receives: after the webhook use $json.body.<field>; after a Set node with keepOtherFields false only the fields it sets exist; after Rename Keys use the new name.",
    );
  });
});
