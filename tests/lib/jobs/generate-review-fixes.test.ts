// @vitest-environment node
/**
 * Phase 3b review fixes for the generation job:
 * - S3b-1 (D-66): `persist` recompiles `state.spec`, requires it to equal the
 *   stored `n8nJson` / `checklist`, re-validates, and on any mismatch ends the
 *   flow `failed` / `INTERNAL` without writing it.
 * - R3b-7 (D-69): a lost lock after `persist` ends the re-claimed job `done`,
 *   the ready flow untouched.
 * - S3b-2: the worker same-user chain check (flow → recommendation →
 *   analysis → project, and the job) ends the job before any GitHub read or
 *   model call, without touching another user's rows.
 */
import { describe, expect, it } from "vitest";

import { compileFlow } from "@/lib/compiler";
import { createFakeGenerationModel } from "@/lib/generation/fake";
import { generateStateSchema, type WorkerDeps } from "@/lib/jobs/types";
import { runOnce } from "@/lib/jobs/worker";
import type { JsonValue } from "@/schemas/flow";

import { ANALYSIS, FakeClock, FakeGitHub, FakeWorkerDb, FLOW, PROJECT, RECOMMENDATION } from "./fakes";

const OTHER_USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type LogLine = { event: string; fields: Record<string, unknown> };

function setup() {
  const clock = new FakeClock();
  const db = new FakeWorkerDb(clock);
  db.seedGeneration({ sourceFiles: ["src/orders.ts"] });
  const github = new FakeGitHub({ "src/orders.ts": "export const x = 1;\n" });
  const model = createFakeGenerationModel();
  const logs: LogLine[] = [];
  const deps: WorkerDeps = {
    db,
    github,
    model,
    now: clock.now,
    workerId: "test-worker",
    log: (event, fields) => logs.push({ event, fields }),
  };
  return { clock, db, github, model, deps, logs };
}

/** Runs steps until the job is queued at `step`. */
async function runUntilStep(deps: WorkerDeps, db: FakeWorkerDb, step: string) {
  for (let i = 0; i < 20 && !(db.job.step === step && db.job.status === "queued"); i += 1) await runOnce(deps);
  expect(db.job.step).toBe(step);
}

describe("S3b-1: persist re-checks the stored output before saving", () => {
  it("untampered state → ready (the re-check passes for a real compile)", async () => {
    const { db, deps } = setup();
    await runUntilStep(deps, db, "persist");
    await runOnce(deps);
    expect(db.flow.status).toBe("ready");
    expect(db.job.status).toBe("done");
  });

  const tamper: [string, (state: Record<string, unknown>) => void][] = [
    [
      "a different valid n8nJson (renamed node)",
      (state) => {
        const workflow = structuredClone(state.n8nJson) as { nodes: { name: string }[] };
        const first = workflow.nodes[0];
        if (first !== undefined) first.name = "Something Else";
        state.n8nJson = workflow as unknown as JsonValue;
      },
    ],
    [
      "n8nJson with an extra node added",
      (state) => {
        const workflow = structuredClone(state.n8nJson) as { nodes: Record<string, unknown>[] };
        workflow.nodes.push({ ...workflow.nodes[0], id: "x", name: "Extra" });
        state.n8nJson = workflow as unknown as JsonValue;
      },
    ],
    [
      "a changed setup checklist",
      (state) => {
        const checklist = structuredClone(state.checklist) as Record<string, unknown[]>;
        for (const key of Object.keys(checklist)) if (Array.isArray(checklist[key])) checklist[key] = [];
        state.checklist = checklist;
      },
    ],
    [
      "a spec that no longer matches the stored export (canvas vs download)",
      (state) => {
        const spec = structuredClone(state.spec) as { name: string };
        spec.name = "A different flow name";
        state.spec = spec;
      },
    ],
  ];

  it.each(tamper)("%s → flow failed / INTERNAL, nothing written, no further model call", async (_label, mutate) => {
    const { db, deps, model, logs } = setup();
    await runUntilStep(deps, db, "persist");
    const state = structuredClone(db.job.state) as Record<string, unknown>;
    mutate(state);
    // Still a valid GenerateState: only the S3b-1 re-check can catch it.
    expect(generateStateSchema.safeParse(state).success).toBe(true);
    db.job.state = state;
    const callsBefore = model.calls.length;

    await runOnce(deps);

    expect(db.flow.status).toBe("failed");
    expect(db.flow.error_code).toBe("INTERNAL");
    expect(db.flow.flow_spec).toBeUndefined();
    expect(db.flow.n8n_json).toBeUndefined();
    expect(db.flowUpdates.some((patch) => patch.status === "ready")).toBe(false);
    expect(db.job.status).toBe("failed");
    expect(db.job.state).toEqual({});
    expect(model.calls.length).toBe(callsBefore);
    expect(logs.find((line) => line.event === "flow.persist_mismatch")?.fields).toEqual({ jobId: db.job.id, flowId: FLOW });
  });

  it("the stored export always equals compileFlow(stored spec) after a ready persist", async () => {
    const { db, deps } = setup();
    await runUntilStep(deps, db, "persist");
    await runOnce(deps);
    const compiled = compileFlow(generateStateSchema.shape.spec.unwrap().parse(db.flow.flow_spec));
    expect(db.flow.n8n_json).toEqual(compiled.workflow);
  });
});

describe("R3b-7: lost lock after persist", () => {
  it("a re-claimed job at persist with a ready flow ends done (state cleared), not failed", async () => {
    const { db, deps, logs } = setup();
    await runUntilStep(deps, db, "persist");
    const real = db.updateJob.bind(db);
    let lost = false;
    db.updateJob = async (jobId, workerId, patch) => {
      if (!lost && patch.status === "done") {
        lost = true;
        // The lock expired and the row went back to the queue before our write.
        Object.assign(db.job, { status: "queued", locked_at: null, locked_by: null });
        return false;
      }
      return real(jobId, workerId, patch);
    };

    const first = await runOnce(deps);
    expect(first.outcome).toBe("lock_lost");
    expect(db.flow.status).toBe("ready");
    expect(db.job.step).toBe("persist");

    await runOnce(deps);
    expect(db.job.status).toBe("done");
    expect(db.job.state).toEqual({});
    expect(db.job.last_error_code).toBeNull();
    expect(db.flow.status).toBe("ready");
    expect(db.flow.error_code).toBeNull();
    expect(db.flowUpdates.filter((patch) => patch.status === "ready")).toHaveLength(1);
    expect(db.flowUpdates.some((patch) => patch.status === "failed")).toBe(false);
    expect(logs.some((line) => line.event === "job.failed")).toBe(false);
  });

  it("a ready flow at any other step is still left alone and the job ends failed", async () => {
    const { db, deps } = setup();
    db.flow.status = "ready";
    await runOnce(deps);
    expect(db.job.status).toBe("failed");
    expect(db.job.last_error_code).toBe("INTERNAL");
    expect(db.flow.status).toBe("ready");
    expect(db.flowUpdates).toHaveLength(0);
  });
});

describe("S3b-2: worker same-user chain check", () => {
  const cases: [string, (db: FakeWorkerDb) => void][] = [
    ["recommendation", (db) => void Object.assign(db.recommendationRefs.get(RECOMMENDATION) ?? {}, { user_id: OTHER_USER })],
    ["analysis", (db) => void Object.assign(db.analyses.get(ANALYSIS) ?? {}, { user_id: OTHER_USER })],
    ["project", (db) => void Object.assign(db.projects.get(PROJECT) ?? {}, { user_id: OTHER_USER })],
    ["job", (db) => void Object.assign(db.job, { user_id: OTHER_USER })],
  ];

  it.each(cases)("the %s owned by another user → flow failed / INTERNAL, no GitHub read, no model call", async (_label, mismatch) => {
    const { db, deps, github, model } = setup();
    mismatch(db);
    const projectBefore = structuredClone(db.projects.get(PROJECT));
    const analysisBefore = structuredClone(db.analyses.get(ANALYSIS));
    const recommendationBefore = structuredClone(db.recommendationRefs.get(RECOMMENDATION));

    await runOnce(deps);

    expect(db.flow.status).toBe("failed");
    expect(db.flow.error_code).toBe("INTERNAL");
    expect(db.job.status).toBe("failed");
    expect(db.job.state).toEqual({});
    expect(github.calls).toEqual([]);
    expect(model.calls).toHaveLength(0);
    expect(db.usage).toHaveLength(0);
    // The other user's rows are not touched.
    expect(db.projects.get(PROJECT)).toEqual(projectBefore);
    expect(db.analyses.get(ANALYSIS)).toEqual(analysisBefore);
    expect(db.recommendationRefs.get(RECOMMENDATION)).toEqual(recommendationBefore);
    expect(db.flowUpdates).toEqual([{ status: "failed", error_code: "INTERNAL" }]);
  });
});
