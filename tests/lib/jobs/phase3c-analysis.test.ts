// @vitest-environment node
import { describe, expect, it } from "vitest";

import { createFakeModel, deriveDrafts } from "@/lib/analysis/model/fake";
import { createFakeGenerationModel } from "@/lib/generation/fake";
import type { WorkerDeps } from "@/lib/jobs/types";
import { runOnce } from "@/lib/jobs/worker";

import { FakeClock, FakeGitHub, FakeWorkerDb } from "./fakes";

/** Phase 3c (D-74): the three new draft fields never fail an analysis or drop a draft; secrets never stored or logged. */

const PLANTED = "sk-ant-" + "api03-" + "Z9".repeat(24);

const REPO: Record<string, string> = {
  "package.json": JSON.stringify({ dependencies: { next: "16" } }),
  "src/app/api/webhooks/orders/route.ts": "export async function POST(req) { await supabase.from('orders').insert(x); }\n",
  "vercel.json": JSON.stringify({ crons: [{ path: "/api/cron", schedule: "0 3 * * *" }] }),
};

function setup(model: ReturnType<typeof createFakeModel>) {
  const clock = new FakeClock();
  const db = new FakeWorkerDb(clock);
  db.seed({});
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  const deps: WorkerDeps = {
    db,
    github: new FakeGitHub(REPO),
    model,
    now: clock.now,
    workerId: "test-worker",
    log: (event, fields) => logs.push({ event, fields }),
  };
  return { db, deps, logs };
}

async function drain(deps: WorkerDeps): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if ((await runOnce(deps)).outcome === "idle") break;
  }
}

describe("analysis with Phase 3c fields", () => {
  it("the fake model's category, size and how_it_works are persisted", async () => {
    const { db, deps, logs } = setup(createFakeModel());
    await drain(deps);
    expect(db.analysis.status).toBe("done");
    expect(db.recommendations.length).toBeGreaterThan(0);
    for (const row of db.recommendations) {
      expect(row.category).not.toBe("other");
      expect(row.size_estimate).not.toBeNull();
      expect(row.how_it_works).not.toBeNull();
    }
    const log = logs.find((entry) => entry.event === "analysis.drafts");
    expect(log?.fields).toMatchObject({ howItWorksDropped: 0 });
  });

  it("every draft with a broken how_it_works → analysis still done with all drafts; fields null / other", async () => {
    // First learn the derived drafts for this repo, then answer with broken variants.
    const probe = setup(createFakeModel());
    await drain(probe.deps);
    const count = probe.db.recommendations.length;
    expect(count).toBeGreaterThan(1);

    const model = createFakeModel();
    const original = model.analyze.bind(model);
    model.analyze = async (input) => {
      const drafts = deriveDrafts(input.prompt).map((item) => ({
        ...(item as Record<string, unknown>),
        category: "not-a-category",
        size_estimate: "huge",
        how_it_works: { trigger: "x", steps: [], requirements: [], benefit: "" },
      }));
      const output = await original(input);
      return { ...output, text: JSON.stringify(drafts) };
    };
    const { db, deps, logs } = setup(model);
    await drain(deps);
    expect(db.analysis.status).toBe("done");
    expect(db.analysis.error_code).toBeNull();
    expect(db.recommendations).toHaveLength(count);
    for (const row of db.recommendations) {
      expect(row).toMatchObject({ category: "other", size_estimate: null, how_it_works: null });
    }
    expect(logs.find((entry) => entry.event === "analysis.drafts")?.fields).toMatchObject({ howItWorksDropped: count });
  });

  it("a planted secret in how_it_works is absent from the stored row, the state and the log", async () => {
    const model = createFakeModel();
    const original = model.analyze.bind(model);
    model.analyze = async (input) => {
      const drafts = deriveDrafts(input.prompt).map((item) => {
        const record = item as Record<string, unknown>;
        const how = record.how_it_works as Record<string, unknown>;
        return { ...record, how_it_works: { ...how, requirements: [`An API key such as ${PLANTED}`] } };
      });
      const output = await original(input);
      return { ...output, text: JSON.stringify(drafts) };
    };
    const { db, deps, logs } = setup(model);
    await drain(deps);
    expect(db.analysis.status).toBe("done");
    expect(db.recommendations.length).toBeGreaterThan(0);
    expect(db.recommendations.every((row) => row.how_it_works === null)).toBe(true);
    expect(JSON.stringify(db.recommendations)).not.toContain(PLANTED);
    for (const written of db.stateWrites) expect(written).not.toContain(PLANTED);
    expect(JSON.stringify(logs)).not.toContain(PLANTED);
    expect(logs.find((entry) => entry.event === "analysis.drafts")?.fields).toMatchObject({
      howItWorksDropped: db.recommendations.length,
    });
  });
});

describe("secret in title / description / rationale (Phase 3c review fixes B4, D-80)", () => {
  /** Only the config (unquoted NAME=VALUE) detectors catch this; built at runtime. */
  const CONFIG_ONLY = ["Xk9v", "Q2mL", "7pR4", "tY8w", "Zb3N", "c6Hd"].join("");

  it("the draft is dropped, droppedSecret counted, the value absent from rows, state and logs", async () => {
    const probe = setup(createFakeModel());
    await drain(probe.deps);
    const count = probe.db.recommendations.length;
    expect(count).toBeGreaterThan(1);

    const model = createFakeModel();
    const original = model.analyze.bind(model);
    model.analyze = async (input) => {
      const drafts = deriveDrafts(input.prompt).map((item, index) =>
        index === 0 ? { ...(item as Record<string, unknown>), description: `Set STRIPE_SECRET=${CONFIG_ONLY} in n8n` } : item,
      );
      const output = await original(input);
      return { ...output, text: JSON.stringify(drafts) };
    };
    const { db, deps, logs } = setup(model);
    await drain(deps);
    expect(db.analysis.status).toBe("done");
    expect(db.recommendations).toHaveLength(count - 1);
    expect(JSON.stringify(db.recommendations)).not.toContain(CONFIG_ONLY);
    for (const written of db.stateWrites) expect(written).not.toContain(CONFIG_ONLY);
    expect(JSON.stringify(logs)).not.toContain(CONFIG_ONLY);
    expect(logs.find((entry) => entry.event === "analysis.drafts")?.fields).toMatchObject({ droppedSecret: 1 });
  });
});

describe("generation input carries category and how_it_works (contract section 11 'Phase 3c' item 4)", () => {
  const how = {
    trigger: "Starts when a new order arrives.",
    steps: ["Receive the order.", "Write a short summary.", "Post it to Slack."],
    requirements: ["A Slack workspace"],
    benefit: "Your team hears about every order right away.",
  };

  async function promptFor(options: Parameters<FakeWorkerDb["seedGeneration"]>[0]): Promise<string> {
    const clock = new FakeClock();
    const db = new FakeWorkerDb(clock);
    db.seedGeneration(options);
    const model = createFakeGenerationModel();
    const deps: WorkerDeps = { db, github: new FakeGitHub({}), model, now: clock.now, workerId: "w" };
    for (let i = 0; i < 40 && db.job.status !== "done" && db.job.status !== "failed"; i += 1) {
      if ((await runOnce(deps)).outcome === "idle") clock.advance(300_000);
    }
    expect(db.flow.status).toBe("ready");
    return model.calls[0]?.prompt ?? "";
  }

  it("sent as data in <recommendation> when not null", async () => {
    const prompt = await promptFor({ category: "notifications", howItWorks: how });
    const block = /<recommendation>\n([\s\S]*?)\n<\/recommendation>/.exec(prompt)?.[1] ?? "{}";
    expect(JSON.parse(block)).toMatchObject({ category: "notifications", how_it_works: how });
  });

  it("left out when null (rows from before Phase 3c)", async () => {
    const prompt = await promptFor({});
    const block = /<recommendation>\n([\s\S]*?)\n<\/recommendation>/.exec(prompt)?.[1] ?? "{}";
    expect(JSON.parse(block)).not.toHaveProperty("category");
    expect(JSON.parse(block)).not.toHaveProperty("how_it_works");
  });
});
