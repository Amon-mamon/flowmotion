// @vitest-environment node
/**
 * BUG-1 test 4 (README-EXPORTED-N8N-BUGS.md, D-91): the model returns a
 * webhook draft with root `$json.<field>` paths once, rule F13 sends it back
 * through the 3-call loop, and the corrected `$json.body.<field>` draft
 * succeeds on the retry with modelCalls = 2.
 */
import { describe, expect, it } from "vitest";

import { createFakeGenerationModel } from "@/lib/generation/fake";
import { generateStateSchema, type WorkerDeps } from "@/lib/jobs/types";
import { runOnce } from "@/lib/jobs/worker";
import { flowSpecSchema } from "@/schemas/flowspec";

import { FakeClock, FakeGitHub, FakeWorkerDb } from "./fakes";

function draft(statusPath: string, namePath: string): string {
  return JSON.stringify({
    version: 1,
    name: "Reservation reminder",
    description: "Posts to the team when a reservation is confirmed.",
    nodes: [
      {
        key: "hook",
        nodeType: "n8n-nodes-base.webhook",
        label: "Webhook",
        params: { path: "reservation", method: "POST", respond: "immediately" },
      },
      {
        key: "confirmed",
        nodeType: "n8n-nodes-base.if",
        label: "Is Confirmed",
        params: { conditions: [{ left: `{{ ${statusPath} }}`, op: "equals", right: "On Reservation" }], combine: "and" },
      },
      {
        key: "notify",
        nodeType: "n8n-nodes-base.slack",
        label: "Notify Team",
        params: { channel: "YOUR_SLACK_CHANNEL", text: `Reservation for {{ ${namePath} }}` },
      },
    ],
    edges: [
      { from: "hook", to: "confirmed" },
      { from: "confirmed", to: "notify", output: 0 },
    ],
    tests: {
      cases: [
        {
          name: "confirmed",
          trigger: { kind: "webhook", payload: { body: { status: "On Reservation", full_name: "Ada" } } },
          mocks: { notify: { ok: true } },
          expect: { reachedNodes: ["hook", "confirmed", "notify"] },
        },
      ],
    },
  });
}

const ROOT_DRAFT = draft("$json.status", '$node["Webhook"].json.full_name');
const BODY_DRAFT = draft("$json.body.status", '$node["Webhook"].json.body.full_name');

describe("generation job: F13 webhook payload paths (BUG-1)", () => {
  it("root-path draft is refused as F13 feedback, the corrected draft succeeds on the retry with modelCalls = 2", async () => {
    const clock = new FakeClock();
    const db = new FakeWorkerDb(clock);
    db.seedGeneration({ sourceFiles: [], triggerKind: "webhook" });
    const model = createFakeGenerationModel({ script: [ROOT_DRAFT, BODY_DRAFT] });
    const deps: WorkerDeps = {
      db,
      github: new FakeGitHub({}),
      model,
      now: clock.now,
      workerId: "test-worker",
      log: () => undefined,
    };

    await runOnce(deps); // context
    expect(db.job.step).toBe("ai");
    await runOnce(deps); // ai: refused
    const refused = generateStateSchema.parse(db.job.state);
    expect(refused.modelCalls).toBe(1);
    // Node 2 is the If node, node 3 the Slack node reading $node["Webhook"].json.full_name.
    expect(refused.feedback).toEqual([
      { rule: "F13", node: 2 },
      { rule: "F13", node: 3 },
    ]);

    await runOnce(deps); // ai: accepted
    const accepted = generateStateSchema.parse(db.job.state);
    expect(accepted.modelCalls).toBe(2);
    expect(model.calls[1]?.prompt).toContain("- F13 (node 2): webhook payload fields are $json.body.<field>");

    for (let i = 0; i < 20 && db.job.status !== "done" && db.job.status !== "failed"; i += 1) {
      const result = await runOnce(deps);
      if (result.outcome === "idle") clock.advance(300_000);
    }
    expect(db.job.status).toBe("done");
    expect(db.flow.status).toBe("ready");
    expect(model.calls).toHaveLength(2);
    const spec = flowSpecSchema.parse(db.flow.flow_spec);
    expect(JSON.stringify(spec)).toContain("$json.body.status");
  });
});
