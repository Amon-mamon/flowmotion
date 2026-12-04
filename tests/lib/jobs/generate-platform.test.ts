// @vitest-environment node
/**
 * Phase 5a fail-closed platform guards in the generation job (R5a-2 (a)/(b),
 * S5a-2): a flow row whose stored platform is not live or not a known id
 * ends INTERNAL at `context` before any GitHub or model call; a flow row
 * whose platform no longer matches `state.platform` ends INTERNAL at
 * `persist` with no flow output stored. Fakes only, no network.
 */
import { describe, expect, it } from "vitest";

import { createFakeGenerationModel } from "@/lib/generation/fake";
import { generateStateSchema, type WorkerDeps } from "@/lib/jobs/types";
import { runOnce } from "@/lib/jobs/worker";

import { FakeClock, FakeGitHub, FakeWorkerDb, FLOW } from "./fakes";

const REPO: Record<string, string> = {
  "src/app/api/orders/route.ts": "export async function POST(req) { return Response.json({ ok: 1 }); }\n",
};

type LogLine = { event: string; fields: Record<string, unknown> };

function setup() {
  const clock = new FakeClock();
  const db = new FakeWorkerDb(clock);
  db.seedGeneration({ sourceFiles: ["src/app/api/orders/route.ts"] });
  const github = new FakeGitHub(REPO);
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

async function drain(deps: WorkerDeps, db: FakeWorkerDb, clock: FakeClock, max = 40) {
  for (let i = 0; i < max; i += 1) {
    if (db.job.status === "done" || db.job.status === "failed") return;
    const result = await runOnce(deps);
    if (result.outcome === "idle") clock.advance(300_000);
  }
}

describe("generation job: stored platform guards (Phase 5a, fail closed)", () => {
  it.each(["make", "bogus-platform-value"])(
    "context: flows.platform %s → INTERNAL, flow.platform_unavailable logged by ids only, zero GitHub and model calls",
    async (stored) => {
      const { db, github, model, deps, clock, logs } = setup();
      db.flow.platform = stored;
      await drain(deps, db, clock);
      expect(db.flow).toMatchObject({ status: "failed", error_code: "INTERNAL" });
      expect(db.flow.flow_spec ?? null).toBeNull();
      expect(github.calls).toEqual([]);
      expect(model.calls).toHaveLength(0);
      expect(db.usage).toHaveLength(0);
      const line = logs.find((entry) => entry.event === "flow.platform_unavailable");
      expect(line?.fields).toEqual({ jobId: db.job.id, flowId: FLOW });
      expect(JSON.stringify(logs)).not.toContain(stored);
    },
  );

  it("persist: the flow row's platform differs from state.platform → INTERNAL, flow.persist_mismatch, nothing stored", async () => {
    const { db, deps, clock, logs } = setup();
    for (let i = 0; i < 20 && db.job.step !== "persist"; i += 1) await runOnce(deps);
    expect(db.job.step).toBe("persist");
    expect(generateStateSchema.parse(db.job.state).platform).toBe("n8n");
    db.flow.platform = "make";
    await drain(deps, db, clock);
    expect(db.flow).toMatchObject({ status: "failed", error_code: "INTERNAL" });
    expect(db.flow.flow_spec ?? null).toBeNull();
    expect(db.flow.n8n_json ?? null).toBeNull();
    expect(db.testRuns).toHaveLength(0);
    expect(logs.find((entry) => entry.event === "flow.persist_mismatch")?.fields).toEqual({ jobId: db.job.id, flowId: FLOW });
  });
});
