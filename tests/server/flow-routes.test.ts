// @vitest-environment node
/**
 * Phase 3b routes (contract section 6, D-41, D-50, D-59):
 * POST /api/recommendations/generate (check order, all-or-nothing, daily cap
 * consumed last), GET /api/flows (scoped, newest first, at most 20),
 * GET /api/flows/:id (ownership, view built from the stored spec with the
 * compiler layout, poll kick), GET /api/flows/:id/export (attachment headers,
 * body = stored JSON, EXPORT_NOT_VALID from the validator and from
 * assertExportSafe), and GET /api/projects/:id/recommendations deriving
 * status / flowId from the newest flow with one flows query.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { compileFlow, layoutFlow } from "@/lib/compiler";
import { deriveFlowSpecDraft } from "@/lib/generation/fake";
import { checkFlowSpec } from "@/lib/flowspec";
import { CATALOG_VERSION, N8N_VERSION } from "@/lib/n8n-catalog/version";
import { flowSpecDraftSchema, type FlowSpec } from "@/schemas/flowspec";

import { tablesFrom, type Tables } from "./helpers/fake-tables";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INSTALL_A = "11111111-1111-4111-8111-111111111111";
const PROJECT_A = "33333333-3333-4333-8333-333333333333";
const PROJECT_B = "33333333-3333-4333-8333-33333333333b";
const ANALYSIS_1 = "44444444-4444-4444-8444-444444444441";
const ANALYSIS_2 = "44444444-4444-4444-8444-444444444442";
const ANALYSIS_B = "44444444-4444-4444-8444-44444444444b";
const REC_1 = "e0000000-0000-4000-8000-000000000001";
const REC_2 = "e0000000-0000-4000-8000-000000000002";
const REC_3 = "e0000000-0000-4000-8000-000000000003";
const REC_4 = "e0000000-0000-4000-8000-000000000004";
const REC_OTHER_ANALYSIS = "e0000000-0000-4000-8000-000000000005";
const REC_B = "e0000000-0000-4000-8000-00000000000b";
const FLOW_READY = "f1000000-0000-4000-8000-000000000001";
const FLOW_GEN = "f1000000-0000-4000-8000-000000000002";
const FLOW_B = "f1000000-0000-4000-8000-00000000000b";
const NEW_FLOW_1 = "f2000000-0000-4000-8000-000000000001";
const NEW_FLOW_2 = "f2000000-0000-4000-8000-000000000002";
const HEAD = "c".repeat(40);

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  order: [] as string[],
  selects: [] as { table: string; columns: string }[],
  forceValidatorOk: false,
  explainThrows: false,
  explainInvalid: false,
  guideThrows: false,
}));

const m = vi.hoisted(() => ({
  getUser: vi.fn(),
  insertGeneratingFlows: vi.fn(),
  insertGenerateJobs: vi.fn<(userId: string, flowIds: readonly string[]) => Promise<void>>(async () => {
    state.order.push("insertJobs");
  }),
  setProjectRepoId: vi.fn(async () => undefined),
  dailyHit: vi.fn(async () => true),
  dailyRefund: vi.fn<(key: string, units: number) => Promise<void>>(async () => undefined),
  deleteRequestFlows: vi.fn<(userId: string, flowIds: readonly string[]) => Promise<void>>(async () => undefined),
  enforceUserLimit: vi.fn(async () => undefined),
  scheduleWorkerTrigger: vi.fn(),
  pollKick: vi.fn(async (): Promise<"none" | "kicked" | "expired"> => "none"),
  expireStaleJobs: vi.fn(async () => {
    state.order.push("expire");
    return 0;
  }),
  audit: vi.fn(async () => undefined),
  logInfo: vi.fn(),
}));

vi.mock("@/lib/env.server", () => ({ getServerEnv: () => ({ APP_URL: "https://app.example.com" }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: m.getUser },
    from: (table: string) => {
      state.order.push(`select:${table}`);
      return tablesFrom(state.tables as Tables, (t, columns) => state.selects.push({ table: t, columns }))(table);
    },
  }),
}));
vi.mock("@/server/rate-limit", () => ({
  RATE_LIMITS: { api: 120, heavy: 10, auth: 20, webhook: 60 },
  enforceUserLimit: m.enforceUserLimit,
  enforceIpLimit: vi.fn(async () => undefined),
  hitViaDatabase: m.dailyHit,
  refundViaDatabase: m.dailyRefund,
}));
vi.mock("@/server/audit", () => ({ audit: m.audit }));
vi.mock("@/server/log", () => ({ logServerInfo: m.logInfo, logServerError: vi.fn() }));
vi.mock("@/server/jobs/trigger", () => ({
  scheduleWorkerTrigger: m.scheduleWorkerTrigger,
  pollKick: m.pollKick,
  expireStaleJobs: m.expireStaleJobs,
}));
vi.mock("@/server/analyses", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/analyses")>()),
  setProjectRepoId: m.setProjectRepoId,
}));
vi.mock("@/server/flows/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/flows/data")>()),
  insertGeneratingFlows: m.insertGeneratingFlows,
  insertGenerateJobs: m.insertGenerateJobs,
  deleteRequestFlows: m.deleteRequestFlows,
}));
vi.mock("@/lib/explain/flow", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/explain/flow")>();
  return {
    explainFlow: (...args: Parameters<typeof real.explainFlow>) => {
      if (state.explainThrows) throw new Error("explain failed");
      const built = real.explainFlow(...args);
      // Forced schema failure (R3c / S3c-3): a summary over the 1,000 cap.
      return state.explainInvalid ? { ...built, summary: "x".repeat(1001) } : built;
    },
  };
});
vi.mock("@/lib/setup-guides/build", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/setup-guides/build")>();
  return {
    ...real,
    buildSetupGuide: (...args: Parameters<typeof real.buildSetupGuide>) => {
      if (state.guideThrows) throw new Error("guide failed");
      return real.buildSetupGuide(...args);
    },
  };
});
vi.mock("@/lib/validator", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/validator")>();
  return {
    ...real,
    validateWorkflow: (workflow: unknown, checklist: unknown) =>
      state.forceValidatorOk ? { ok: true } : real.validateWorkflow(workflow, checklist),
  };
});

import { GET as exportFlow } from "@/app/api/flows/[id]/export/route";
import { GET as getFlow } from "@/app/api/flows/[id]/route";
import { GET as listFlows } from "@/app/api/flows/route";
import { GET as getRecommendations } from "@/app/api/projects/[id]/recommendations/route";
import { POST as generate } from "@/app/api/recommendations/generate/route";
import { explainFlow } from "@/lib/explain/flow";
import { flowSize } from "@/lib/explain/size";
import { exportSlug } from "@/server/flows/export";
import { ApiError } from "@/server/http";
import { flowDetailSchema, flowsResponseSchema, generateResponseSchema } from "@/schemas/flow";
import { recommendationsResponseSchema } from "@/schemas/recommendation";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

function post(body: unknown, origin?: string): Request {
  return new Request("https://app.example.com/api/recommendations/generate", {
    method: "POST",
    headers: { "content-type": "application/json", ...(origin === undefined ? {} : { origin }) },
    body: JSON.stringify(body),
  });
}
const get = (path: string) => new Request(`https://app.example.com${path}`);

async function json(response: Response) {
  return (await response.json()) as { ok: boolean; data?: unknown; error?: { code: string; message: string } };
}

function readySpec(): FlowSpec {
  const checked = checkFlowSpec(flowSpecDraftSchema.parse(deriveFlowSpecDraft('<recommendation>\n{"trigger_kind":"webhook"}\n</recommendation>')), null);
  if (!checked.ok) throw new Error("fixture spec must pass");
  return checked.spec;
}

const SPEC = readySpec();
const COMPILED = compileFlow(SPEC);

const rec = (id: string, analysisId: string, userId = USER_A, title = "Alert Slack on orders") => ({
  id,
  analysis_id: analysisId,
  user_id: userId,
  title,
  description: "Post to Slack when an order arrives.",
  trigger_kind: "webhook",
  confidence: 0.8,
  source_files: ["src/orders.ts"],
  required_credentials: ["Slack"],
  risk_level: "low",
  node_types: ["n8n-nodes-base.webhook"],
  rationale: "Orders arrive by webhook.",
  estimated_tokens: 4100,
  status: "new",
});

const flow = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  user_id: USER_A,
  recommendation_id: REC_1,
  name: SPEC.name,
  status: "ready",
  error_code: null,
  created_at: "2026-11-27T10:00:00+00:00",
  flow_spec: SPEC,
  n8n_json: structuredClone(COMPILED.workflow),
  setup_checklist: structuredClone(COMPILED.checklist),
  catalog_version: CATALOG_VERSION,
  n8n_version: N8N_VERSION,
  platform: "n8n",
  ...overrides,
});

function seed(options: { syncedAt?: string | null; lastCommit?: string | null; installation?: string | null; repoName?: string } = {}) {
  state.tables = {
    flow_test_runs: [],
    github_installations: [
      {
        id: INSTALL_A,
        user_id: USER_A,
        installation_id: 4242,
        repos_synced_at: options.syncedAt === undefined ? new Date().toISOString() : options.syncedAt,
      },
    ],
    github_installation_repos: [
      {
        user_id: USER_A,
        installation_id: INSTALL_A,
        repo_id: 101,
        repo_full_name: options.repoName ?? "octo/site",
        private: true,
        default_branch: "main",
      },
    ],
    projects: [
      {
        id: PROJECT_A,
        user_id: USER_A,
        installation_id: options.installation === undefined ? INSTALL_A : options.installation,
        repo_full_name: "octo/site",
        repo_id: 101,
        default_branch: "main",
        branch: "main",
        status: "valid",
        invalid_reason: null,
        detected_kind: "website",
        last_commit_sha: options.lastCommit === undefined ? HEAD : options.lastCommit,
        stale: false,
        created_at: "2026-11-12T10:00:00+00:00",
      },
      {
        id: PROJECT_B,
        user_id: USER_B,
        installation_id: null,
        repo_full_name: "evil/repo",
        repo_id: 999,
        default_branch: "main",
        branch: "main",
        status: "valid",
        invalid_reason: null,
        detected_kind: "app",
        last_commit_sha: HEAD,
        stale: false,
        created_at: "2026-11-12T10:00:00+00:00",
      },
    ],
    analyses: [
      { id: ANALYSIS_1, project_id: PROJECT_A, user_id: USER_A, commit_sha: HEAD, status: "done" },
      { id: ANALYSIS_2, project_id: PROJECT_A, user_id: USER_A, commit_sha: HEAD, status: "done" },
      { id: ANALYSIS_B, project_id: PROJECT_B, user_id: USER_B, commit_sha: HEAD, status: "done" },
    ],
    recommendations: [
      rec(REC_1, ANALYSIS_1, USER_A, "Top"),
      rec(REC_2, ANALYSIS_1, USER_A, "Second"),
      rec(REC_3, ANALYSIS_1, USER_A, "Third"),
      rec(REC_4, ANALYSIS_1, USER_A, "Fourth"),
      rec(REC_OTHER_ANALYSIS, ANALYSIS_2),
      rec(REC_B, ANALYSIS_B, USER_B),
    ],
    flows: [],
    jobs: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  state.order = [];
  state.selects = [];
  state.forceValidatorOk = false;
  state.explainThrows = false;
  state.explainInvalid = false;
  state.guideThrows = false;
  seed();
  m.getUser.mockResolvedValue({ data: { user: { id: USER_A, email: "a@example.com" } }, error: null });
  m.insertGenerateJobs.mockImplementation(async () => {
    state.order.push("insertJobs");
  });
  m.insertGeneratingFlows.mockImplementation(async (input: { recommendations: { id: string }[] }) => {
    state.order.push("insert");
    return input.recommendations.map((_, i) => (i === 0 ? NEW_FLOW_1 : NEW_FLOW_2));
  });
  m.dailyHit.mockImplementation(async () => {
    state.order.push("dailyCap");
    return true;
  });
});

describe("POST /api/recommendations/generate", () => {
  it("202 { flowIds } in request order; flows named by title; trigger; one audit per flow; limit route generate 10/min", async () => {
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_2, REC_1] }, "https://app.example.com"), ctx(""));
    expect(response.status).toBe(202);
    const body = await json(response);
    expect(generateResponseSchema.parse(body.data)).toEqual({ flowIds: [NEW_FLOW_1, NEW_FLOW_2] });
    expect(m.insertGeneratingFlows).toHaveBeenCalledWith({
      userId: USER_A,
      recommendations: [
        { id: REC_2, title: "Second" },
        { id: REC_1, title: "Top" },
      ],
      platform: "n8n",
    });
    expect(m.scheduleWorkerTrigger).toHaveBeenCalledWith({ userId: USER_A });
    expect(m.audit.mock.calls).toEqual([
      [USER_A, "flow.generate", NEW_FLOW_1],
      [USER_A, "flow.generate", NEW_FLOW_2],
    ]);
    expect(m.enforceUserLimit).toHaveBeenCalledWith("generate", USER_A, 10);
    // The daily cap counts each recommendation.
    expect(m.dailyHit).toHaveBeenCalledTimes(2);
  });

  it("check order: recommendations → analysis → project → repo access → expire → active flows → insert flows → daily cap → insert jobs (D-67)", async () => {
    await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    const relevant = state.order.filter((step) =>
      [
        "select:recommendations",
        "select:analyses",
        "select:projects",
        "select:github_installations",
        "select:github_installation_repos",
        "expire",
        "select:flows",
        "dailyCap",
        "insert",
        "insertJobs",
      ].includes(step),
    );
    expect(relevant).toEqual([
      "select:recommendations",
      "select:analyses",
      "select:projects",
      "select:github_installations",
      "select:github_installation_repos",
      "expire",
      "select:flows",
      "insert",
      "dailyCap",
      "insertJobs",
    ]);
  });

  it("unauthenticated → 401; cross-origin → 403; both before any read", async () => {
    m.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect((await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""))).status).toBe(401);
    const forbidden = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }, "https://evil.example"), ctx(""));
    expect(forbidden.status).toBe(403);
    expect(state.order.filter((step) => step.startsWith("select:"))).toEqual([]);
  });

  it.each([
    [{ recommendationIds: [] }],
    [{ recommendationIds: [REC_1, REC_1] }],
    [{ recommendationIds: ["not-a-uuid"] }],
    [{ recommendationIds: Array.from({ length: 9 }, (_, i) => `e0000000-0000-4000-8000-00000000010${i}`) }],
    [{ recommendationIds: [REC_1], allowStale: "yes" }],
    [{ recommendationIds: [REC_1], extra: 1, allowStale: 1 }],
  ])("invalid body → 400 VALIDATION_ERROR (%#)", async (payload) => {
    const response = await generate(post({ platform: "n8n", ...payload }), ctx(""));
    expect(response.status).toBe(400);
    const error = (await json(response)).error;
    expect(error?.code).toBe("VALIDATION_ERROR");
    // Phase 5a: only a platform failure says "Choose a platform."; others keep today's message.
    expect(error?.message).not.toBe("Choose a platform.");
    expect(m.dailyHit).not.toHaveBeenCalled();
  });

  it("another user's recommendation → NOT_FOUND, nothing else read or consumed", async () => {
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_1, REC_B] }), ctx(""));
    expect(response.status).toBe(404);
    expect(state.order).not.toContain("select:github_installations");
    expect(m.dailyHit).not.toHaveBeenCalled();
    expect(m.insertGeneratingFlows).not.toHaveBeenCalled();
  });

  it("recommendations from two analyses → VALIDATION_ERROR", async () => {
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_1, REC_OTHER_ANALYSIS] }), ctx(""));
    expect(response.status).toBe(400);
    expect((await json(response)).error?.message).toBe("Choose recommendations from one analysis.");
  });

  it("project without installation → VALIDATION_ERROR reconnect, before repo access", async () => {
    seed({ installation: null });
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect(response.status).toBe(400);
    expect((await json(response)).error?.message).toBe("Reconnect GitHub to generate flows");
    expect(state.order).not.toContain("select:github_installations");
  });

  it("stale repo access set → GITHUB_REFRESH_REQUIRED; renamed repo (name mismatch) → GITHUB_REFRESH_REQUIRED", async () => {
    seed({ syncedAt: "2026-01-01T00:00:00Z" });
    const stale = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect(stale.status).toBe(403);
    expect((await json(stale)).error?.code).toBe("GITHUB_REFRESH_REQUIRED");
    seed({ repoName: "octo/renamed" });
    const renamed = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect((await json(renamed)).error?.code).toBe("GITHUB_REFRESH_REQUIRED");
    expect(m.dailyHit).not.toHaveBeenCalled();
  });

  it("a generating or ready flow already exists → VALIDATION_ERROR; a failed one does not block", async () => {
    state.tables.flows = [flow(FLOW_GEN, { recommendation_id: REC_1, status: "generating" })];
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect(response.status).toBe(400);
    expect((await json(response)).error?.message).toBe("A flow for n8n already exists for this recommendation.");
    expect(m.dailyHit).not.toHaveBeenCalled();

    state.tables.flows = [flow(FLOW_GEN, { recommendation_id: REC_1, status: "failed" })];
    expect((await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""))).status).toBe(202);
  });

  it("analysis commit differs from the project head → 409 PROJECT_STALE_ANALYSIS unless allowStale; cap not consumed", async () => {
    seed({ lastCommit: "d".repeat(40) });
    const stale = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect(stale.status).toBe(409);
    expect((await json(stale)).error?.code).toBe("PROJECT_STALE_ANALYSIS");
    expect(m.dailyHit).not.toHaveBeenCalled();
    const allowed = await generate(post({ platform: "n8n", recommendationIds: [REC_1], allowStale: true }), ctx(""));
    expect(allowed.status).toBe(202);
    const notAllowed = await generate(post({ platform: "n8n", recommendationIds: [REC_1], allowStale: false }), ctx(""));
    expect(notAllowed.status).toBe(409);
  });

  it("daily cap reached → 429 DAILY_CAP_REACHED with the reset message; this request's rows deleted; its unit refunded (D-67)", async () => {
    m.dailyHit.mockResolvedValue(false);
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect(response.status).toBe(429);
    expect(await json(response)).toEqual({
      ok: false,
      error: { code: "DAILY_CAP_REACHED", message: "Daily limit of 30 generations reached. It resets at 00:00 UTC." },
    });
    expect(m.deleteRequestFlows).toHaveBeenCalledWith(USER_A, [NEW_FLOW_1]);
    expect(m.dailyRefund).toHaveBeenCalledWith(expect.stringMatching(/^daily:generate:/), 1);
    // The cap is enforced before any job is queued: no worker can claim this request.
    expect(m.insertGenerateJobs).not.toHaveBeenCalled();
    expect(m.scheduleWorkerTrigger).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("S3b-5: a 2-id request crossing the cap on unit 2 → DAILY_CAP_REACHED, both rows deleted, both units given back", async () => {
    let hits = 0;
    m.dailyHit.mockImplementation(async () => {
      hits += 1;
      return hits < 2;
    });
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_2, REC_1] }), ctx(""));
    expect(response.status).toBe(429);
    expect((await json(response)).error?.code).toBe("DAILY_CAP_REACHED");
    expect(m.deleteRequestFlows).toHaveBeenCalledWith(USER_A, [NEW_FLOW_1, NEW_FLOW_2]);
    expect(m.dailyRefund.mock.calls).toEqual([[expect.stringMatching(/^daily:generate:/), 2]]);
    expect(m.insertGenerateJobs).not.toHaveBeenCalled();
    expect(m.scheduleWorkerTrigger).not.toHaveBeenCalled();
  });

  it("S3b-5: a cap database error after one unit → INTERNAL, rows deleted, the counted unit given back", async () => {
    let hits = 0;
    m.dailyHit.mockImplementation(async () => {
      hits += 1;
      if (hits === 2) throw new Error("db down");
      return true;
    });
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_2, REC_1] }), ctx(""));
    expect(response.status).toBe(500);
    expect(m.deleteRequestFlows).toHaveBeenCalledWith(USER_A, [NEW_FLOW_1, NEW_FLOW_2]);
    expect(m.dailyRefund.mock.calls).toEqual([[expect.stringMatching(/^daily:generate:/), 1]]);
    expect(m.insertGenerateJobs).not.toHaveBeenCalled();
  });

  it("S3bR-1: cap refused and the flow cleanup fails → still DAILY_CAP_REACHED, no refund, no job row", async () => {
    m.dailyHit.mockResolvedValue(false);
    m.deleteRequestFlows.mockRejectedValueOnce(new Error("flows delete failed: 500"));
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect(response.status).toBe(429);
    expect((await json(response)).error?.code).toBe("DAILY_CAP_REACHED");
    expect(m.dailyRefund).not.toHaveBeenCalled();
    expect(m.insertGenerateJobs).not.toHaveBeenCalled();
    expect(m.scheduleWorkerTrigger).not.toHaveBeenCalled();
  });

  it("D-67: a failed job insert after the cap passed → INTERNAL and every unit given back", async () => {
    m.insertGenerateJobs.mockRejectedValueOnce(new Error("jobs insert failed: 500"));
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_2, REC_1] }), ctx(""));
    expect(response.status).toBe(500);
    expect(m.dailyRefund.mock.calls).toEqual([[expect.stringMatching(/^daily:generate:/), 2]]);
    expect(m.scheduleWorkerTrigger).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("R3b-1 / S3b-5: a racing insert rejected by the partial unique index → the 'already exists' error; no cap unit used, no trigger or audit", async () => {
    const { ApiError } = await import("@/server/http");
    m.insertGeneratingFlows.mockRejectedValueOnce(new ApiError("VALIDATION_ERROR", "A flow for n8n already exists for this recommendation."));
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect(response.status).toBe(400);
    expect((await json(response)).error?.message).toBe("A flow for n8n already exists for this recommendation.");
    expect(m.dailyHit).not.toHaveBeenCalled();
    expect(m.dailyRefund).not.toHaveBeenCalled();
    expect(m.scheduleWorkerTrigger).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("R3b-1 / S3b-5: a failed flow insert → INTERNAL with no cap unit used", async () => {
    m.insertGeneratingFlows.mockRejectedValueOnce(new Error("flows insert failed: 500"));
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_1] }), ctx(""));
    expect(response.status).toBe(500);
    expect(m.dailyHit).not.toHaveBeenCalled();
    expect(m.scheduleWorkerTrigger).not.toHaveBeenCalled();
  });

  it("success consumes exactly one unit per id and refunds nothing", async () => {
    const response = await generate(post({ platform: "n8n", recommendationIds: [REC_2, REC_1] }), ctx(""));
    expect(response.status).toBe(202);
    expect(m.dailyHit).toHaveBeenCalledTimes(2);
    expect(m.dailyRefund).not.toHaveBeenCalled();
    expect(m.deleteRequestFlows).not.toHaveBeenCalled();
  });
});

describe("Phase 5a: platform on generate (D-128, D-129; contract section 6)", () => {
  const dbReads = () => state.order.filter((step) => step.startsWith("select:"));

  it.each([
    [{ recommendationIds: [REC_1] }],
    [{ recommendationIds: [REC_1], platform: "x" }],
    [{ recommendationIds: [REC_1], platform: null }],
    [{ recommendationIds: [REC_1], platform: "N8N" }],
    [{ recommendationIds: [], platform: 42 }],
  ])("missing or unknown platform → VALIDATION_ERROR 'Choose a platform.', no read, no cap, no insert (%#)", async (payload) => {
    const response = await generate(post(payload), ctx(""));
    expect(response.status).toBe(400);
    expect((await json(response)).error).toEqual({ code: "VALIDATION_ERROR", message: "Choose a platform." });
    expect(dbReads()).toEqual([]);
    expect(m.dailyHit).not.toHaveBeenCalled();
    expect(m.insertGeneratingFlows).not.toHaveBeenCalled();
  });

  it.each([
    ["make", "Make is coming soon. Choose an available platform."],
    ["activepieces", "Activepieces is coming soon. Choose an available platform."],
    ["zapier", "Zapier is coming soon. Choose an available platform."],
  ])("coming-soon platform %s → VALIDATION_ERROR with its label, no read, no cap, no insert", async (platform, message) => {
    const response = await generate(post({ recommendationIds: [REC_1], platform }), ctx(""));
    expect(response.status).toBe(400);
    expect((await json(response)).error).toEqual({ code: "VALIDATION_ERROR", message });
    expect(dbReads()).toEqual([]);
    expect(m.dailyHit).not.toHaveBeenCalled();
    expect(m.insertGeneratingFlows).not.toHaveBeenCalled();
  });

  it("invalid JSON keeps today's message", async () => {
    const request = new Request("https://app.example.com/api/recommendations/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    const response = await generate(request, ctx(""));
    expect((await json(response)).error).toEqual({ code: "VALIDATION_ERROR", message: "Request body must be JSON." });
  });

  it("Origin and the rate limit still come first", async () => {
    const forbidden = await generate(post({ recommendationIds: [REC_1], platform: "make" }, "https://evil.example"), ctx(""));
    expect(forbidden.status).toBe(403);
    m.enforceUserLimit.mockRejectedValueOnce(new ApiError("RATE_LIMITED"));
    const limited = await generate(post({ recommendationIds: [REC_1] }), ctx(""));
    expect(limited.status).toBe(429);
    expect(dbReads()).toEqual([]);
  });

  it("a recommendation with a step outside the 32 → 'Can't build this on n8n. …', no cap unit, no insert, no repo access", async () => {
    state.tables.recommendations = (state.tables.recommendations ?? []).map((row) =>
      row.id === REC_2 ? { ...row, node_types: ["n8n-nodes-base.webhook", "n8n-nodes-base.code"] } : row,
    );
    const response = await generate(post({ recommendationIds: [REC_1, REC_2], platform: "n8n" }), ctx(""));
    expect(response.status).toBe(400);
    expect((await json(response)).error).toEqual({
      code: "VALIDATION_ERROR",
      message: "Can't build this on n8n. Uses a step not available on n8n.",
    });
    expect(state.order).not.toContain("select:github_installations");
    expect(m.dailyHit).not.toHaveBeenCalled();
    expect(m.insertGeneratingFlows).not.toHaveBeenCalled();
    // The trigger_kind and node_types come from the recommendations query it already makes.
    expect(state.selects.find((entry) => entry.table === "recommendations")?.columns).toContain("node_types");
    expect(state.order.filter((step) => step === "select:recommendations")).toHaveLength(1);
  });

  it("an unknown stored trigger kind is refused the same way", async () => {
    state.tables.recommendations = (state.tables.recommendations ?? []).map((row) =>
      row.id === REC_1 ? { ...row, trigger_kind: "cron" } : row,
    );
    const response = await generate(post({ recommendationIds: [REC_1], platform: "n8n" }), ctx(""));
    expect((await json(response)).error?.message).toBe("Can't build this on n8n. Uses a step not available on n8n.");
  });

  it("{ recommendationIds: [id], platform: 'n8n' } → 202 and the flow row gets platform n8n; the stale retry keeps it", async () => {
    const ok = await generate(post({ recommendationIds: [REC_1], platform: "n8n" }), ctx(""));
    expect(ok.status).toBe(202);
    expect(m.insertGeneratingFlows).toHaveBeenLastCalledWith(expect.objectContaining({ platform: "n8n" }));
    vi.clearAllMocks();
    m.insertGeneratingFlows.mockImplementation(async () => [NEW_FLOW_1]);
    seed({ lastCommit: "d".repeat(40) });
    const stale = await generate(post({ recommendationIds: [REC_1], platform: "n8n" }), ctx(""));
    expect((await json(stale)).error?.code).toBe("PROJECT_STALE_ANALYSIS");
    const retry = await generate(post({ recommendationIds: [REC_1], platform: "n8n", allowStale: true }), ctx(""));
    expect(retry.status).toBe(202);
    expect(m.insertGeneratingFlows).toHaveBeenCalledTimes(1);
    expect(m.insertGeneratingFlows).toHaveBeenLastCalledWith(expect.objectContaining({ platform: "n8n" }));
  });
});

describe("Phase 5a: one active flow per recommendation PER PLATFORM (OQ-51 = A)", () => {
  it("an active flow on another platform does not block; the new flow is stored for the chosen platform", async () => {
    // A ready flow of REC_1 on another platform (stored value; the route builds only live platforms).
    state.tables.flows = [flow(FLOW_READY, { recommendation_id: REC_1, status: "ready", platform: "make" })];
    const response = await generate(post({ recommendationIds: [REC_1], platform: "n8n" }), ctx(""));
    expect(response.status).toBe(202);
    expect(m.insertGeneratingFlows).toHaveBeenCalledWith(expect.objectContaining({ platform: "n8n" }));
  });

  it.each(["generating", "ready"])("a %s flow on the SAME platform is refused with the per-platform copy; no cap, no insert", async (status) => {
    state.tables.flows = [
      flow(FLOW_READY, { recommendation_id: REC_1, status: "ready", platform: "make" }),
      flow(FLOW_GEN, { recommendation_id: REC_1, status, platform: "n8n" }),
    ];
    const response = await generate(post({ recommendationIds: [REC_1], platform: "n8n" }), ctx(""));
    expect(response.status).toBe(400);
    expect((await json(response)).error).toEqual({
      code: "VALIDATION_ERROR",
      message: "A flow for n8n already exists for this recommendation.",
    });
    expect(m.dailyHit).not.toHaveBeenCalled();
    expect(m.insertGeneratingFlows).not.toHaveBeenCalled();
  });
});

describe("Phase 5a: platform on the read routes", () => {
  it("GET /api/flows items carry platform; a row without the column reads n8n; the list selects platform", async () => {
    const legacy = flow("f5000000-0000-4000-8000-000000000002", { created_at: "2026-11-27T09:00:00+00:00" });
    delete (legacy as Record<string, unknown>).platform;
    state.tables.flows = [flow("f5000000-0000-4000-8000-000000000001"), legacy];
    const response = await listFlows(get("/api/flows"), ctx(""));
    const { flows } = flowsResponseSchema.parse((await json(response)).data);
    expect(flows.map((item) => item.platform)).toEqual(["n8n", "n8n"]);
    expect(state.selects.find((entry) => entry.table === "flows")?.columns).toContain("platform");
  });

  it("GET /api/flows: a stored platform outside the four ids reads n8n, is logged by flow id only, and never fails the list (R5a-1)", async () => {
    const BAD = "f5000000-0000-4000-8000-000000000001";
    const GOOD = "f5000000-0000-4000-8000-000000000002";
    state.tables.flows = [
      flow(BAD, { platform: "bogus-platform-value", created_at: "2026-11-27T10:00:00+00:00" }),
      flow(GOOD, { platform: "make", created_at: "2026-11-27T09:00:00+00:00" }),
    ];
    const response = await listFlows(get("/api/flows"), ctx(""));
    expect(response.status).toBe(200);
    const { flows } = flowsResponseSchema.parse((await json(response)).data);
    expect(flows.map((item) => [item.id, item.platform])).toEqual([
      [BAD, "n8n"],
      [GOOD, "make"],
    ]);
    expect(m.logInfo).toHaveBeenCalledWith("flows.list", { flowId: BAD, code: "PLATFORM_UNREADABLE" });
    expect(JSON.stringify(m.logInfo.mock.calls)).not.toContain("bogus-platform-value");
  });

  it("GET /api/projects/:id/recommendations items carry platformSupport (n8n supported) and parse with the schema", async () => {
    state.tables.analyses = [{ id: ANALYSIS_1, project_id: PROJECT_A, user_id: USER_A, status: "done", finished_at: "2026-11-27T10:00:00+00:00", started_at: "2026-11-27T09:00:00+00:00" }];
    state.tables.recommendations = (state.tables.recommendations ?? []).map((row) =>
      row.id === REC_2 ? { ...row, node_types: ["n8n-nodes-base.code"] } : row,
    );
    const response = await getRecommendations(get(`/api/projects/${PROJECT_A}/recommendations`), ctx(PROJECT_A));
    const data = recommendationsResponseSchema.parse((await json(response)).data);
    const byId = new Map(data.recommendations.map((item) => [item.id, item]));
    expect(byId.get(REC_1)?.platformSupport).toEqual([
      { platform: "n8n", supported: true, reason: null },
      { platform: "make", supported: false, reason: "Coming soon" },
      { platform: "activepieces", supported: false, reason: "Coming soon" },
      { platform: "zapier", supported: false, reason: "Coming soon" },
    ]);
    expect(byId.get(REC_2)?.platformSupport[0]).toEqual({
      platform: "n8n",
      supported: false,
      reason: "Uses a step not available on n8n",
    });
  });
});

describe("GET /api/flows", () => {
  it("returns only the user's flows, newest first, at most 20, with links", async () => {
    state.tables.flows = [
      ...Array.from({ length: 25 }, (_, i) =>
        flow(`f3000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`, {
          created_at: `2026-11-27T10:${String(i).padStart(2, "0")}:00+00:00`,
          name: `Flow ${i}`,
          status: i % 3 === 0 ? "failed" : "ready",
          error_code: i % 3 === 0 ? "GENERATION_EXHAUSTED" : null,
        }),
      ),
      flow(FLOW_B, { user_id: USER_B, recommendation_id: REC_B, created_at: "2026-11-28T10:00:00+00:00" }),
    ];
    const response = await listFlows(get("/api/flows"), ctx(""));
    expect(response.status).toBe(200);
    const { flows } = flowsResponseSchema.parse((await json(response)).data);
    expect(flows).toHaveLength(20);
    expect(flows.map((item) => item.id)).not.toContain(FLOW_B);
    expect(flows[0]).toMatchObject({
      name: "Flow 24",
      analysisId: ANALYSIS_1,
      projectId: PROJECT_A,
      repoFullName: "octo/site",
      recommendationId: REC_1,
    });
    expect(flows.find((item) => item.name === "Flow 21")?.errorCode).toBe("GENERATION_EXHAUSTED");
    // No n8n_json on the list query; Phase 3c reads flow_spec for the size.
    const flowSelect = state.selects.find((entry) => entry.table === "flows");
    expect(flowSelect?.columns).not.toContain("n8n_json");
    expect(flowSelect?.columns).not.toContain("setup_checklist");
    expect(flowSelect?.columns).toContain("flow_spec");
  });
});

describe("Phase 4: test run summaries on the read routes (D-108)", () => {
  const RUN_ID = "a4000000-0000-4000-8000-000000000001";
  const runRow = (id: string, flowId: string, createdAt: string, level: "valid" | "simulated", passed: boolean, userId = USER_A) => ({
    id,
    flow_id: flowId,
    user_id: userId,
    level,
    passed,
    source: "user",
    simulator_version: "1",
    created_at: createdAt,
    results: {
      error: null,
      caseCount: 2,
      failedCaseCount: passed ? 0 : 1,
      coverage: { covered: level === "simulated" ? 2 : 1, total: 2 },
      problemCount: passed ? 0 : 1,
      warningCount: 0,
      cases: [],
      branches: [],
      expectedSetup: { credentials: [], placeholders: [] },
    },
  });

  it("FlowDetail.latestTestRun is the extended summary of the newest run", async () => {
    state.tables.flows = [flow(FLOW_READY)];
    state.tables.flow_test_runs = [
      runRow("a4000000-0000-4000-8000-000000000000", FLOW_READY, "2026-12-04T09:00:00+00:00", "valid", false),
      runRow(RUN_ID, FLOW_READY, "2026-12-04T10:00:00+00:00", "simulated", true),
    ];
    const detail = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY)))).data);
    expect(detail.latestTestRun).toEqual({
      id: RUN_ID,
      level: "simulated",
      passed: true,
      createdAt: "2026-12-04T10:00:00.000Z",
      source: "user",
      error: null,
      caseCount: 2,
      failedCaseCount: 0,
      coverage: { covered: 2, total: 2 },
      problemCount: 0,
      warningCount: 0,
    });
  });

  it("GET /api/flows fills testLevel / testPassed from the newest run per flow in one query", async () => {
    const OTHER = "f1000000-0000-4000-8000-000000000003";
    state.tables.flows = [
      flow(FLOW_READY),
      flow(OTHER, { created_at: "2026-11-26T10:00:00+00:00" }),
      flow(FLOW_GEN, { status: "generating", created_at: "2026-11-25T10:00:00+00:00" }),
    ];
    state.tables.flow_test_runs = [
      runRow("a4000000-0000-4000-8000-000000000002", FLOW_READY, "2026-12-04T09:00:00+00:00", "simulated", true),
      runRow("a4000000-0000-4000-8000-000000000003", FLOW_READY, "2026-12-04T10:00:00+00:00", "valid", false),
      runRow("a4000000-0000-4000-8000-000000000004", FLOW_GEN, "2026-12-04T10:00:00+00:00", "valid", true),
      runRow("a4000000-0000-4000-8000-000000000005", FLOW_B, "2026-12-04T10:00:00+00:00", "simulated", true, USER_B),
    ];
    state.order = [];
    const { flows } = flowsResponseSchema.parse((await json(await listFlows(get("/api/flows"), ctx("")))).data);
    expect(flows.map((item) => [item.id, item.testLevel, item.testPassed])).toEqual([
      [FLOW_READY, "valid", false],
      [OTHER, null, null],
      [FLOW_GEN, null, null], // R4-7: a flow that is not ready reports no verdict
    ]);
    expect(state.order.filter((step) => step === "select:flow_test_runs")).toHaveLength(1);
  });
});

describe("GET /api/flows/:id", () => {
  it("ready flow → FlowDetail built from the stored spec; positions equal the compiler layout; no raw spec / tests / n8n_json", async () => {
    state.tables.flows = [flow(FLOW_READY)];
    const response = await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY));
    expect(response.status).toBe(200);
    const raw = (await json(response)).data as Record<string, unknown>;
    for (const key of ["flowSpec", "flow_spec", "tests", "n8nJson", "n8n_json"]) expect(raw).not.toHaveProperty(key);
    expect(JSON.stringify(raw)).not.toContain("Happy path");
    const detail = flowDetailSchema.parse(raw);
    expect(detail).toMatchObject({
      id: FLOW_READY,
      recommendationId: REC_1,
      analysisId: ANALYSIS_1,
      projectId: PROJECT_A,
      repoFullName: "octo/site",
      description: SPEC.description,
      status: "ready",
      errorCode: null,
      n8nVersion: N8N_VERSION,
      catalogVersion: CATALOG_VERSION,
      checklist: COMPILED.checklist,
      latestTestRun: null,
    });
    const layout = layoutFlow(SPEC.nodes, SPEC.edges);
    expect(detail.nodes.map((node) => [node.key, node.position])).toEqual(
      SPEC.nodes.map((node) => [node.key, layout.get(node.key)]),
    );
    // The canvas positions match the export.
    expect(detail.nodes.map((node) => [node.position.x, node.position.y])).toEqual(
      COMPILED.workflow.nodes.map((node) => node.position),
    );
    expect(detail.nodes[2]).toMatchObject({ nodeType: "n8n-nodes-base.slack", tier: 2, credential: "Slack", outputs: 1, outputLabels: [""] });
    expect(detail.edges.map((edge) => edge.id)).toEqual(["incoming:0->summary:0", "summary:0->notify:0"]);
    expect(m.pollKick).not.toHaveBeenCalled();
  });

  it("another user's flow or a malformed id → NOT_FOUND", async () => {
    state.tables.flows = [flow(FLOW_B, { user_id: USER_B, recommendation_id: REC_B })];
    expect((await getFlow(get(`/api/flows/${FLOW_B}`), ctx(FLOW_B))).status).toBe(404);
    expect((await getFlow(get("/api/flows/x"), ctx("x"))).status).toBe(404);
  });

  it("generating flow → poll kick for its generate job; no nodes or checklist; expired → re-read", async () => {
    state.tables.flows = [
      flow(FLOW_GEN, { status: "generating", flow_spec: null, n8n_json: null, setup_checklist: null, catalog_version: null, n8n_version: null }),
    ];
    const first = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_GEN}`), ctx(FLOW_GEN)))).data);
    expect(m.pollKick).toHaveBeenCalledWith(USER_A, FLOW_GEN, "generate");
    expect(first).toMatchObject({ status: "generating", nodes: [], edges: [], checklist: null, description: null });

    m.pollKick.mockImplementationOnce(async () => {
      const row = state.tables.flows?.[0];
      if (row !== undefined) Object.assign(row, { status: "failed", error_code: "JOB_EXPIRED" });
      return "expired";
    });
    const second = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_GEN}`), ctx(FLOW_GEN)))).data);
    expect(second).toMatchObject({ status: "failed", errorCode: "JOB_EXPIRED" });
  });
});

describe("GET /api/flows/:id/export", () => {
  it("attachment headers; body equals the stored JSON pretty-printed; audit flow.export; limit route export 10/min", async () => {
    state.tables.flows = [flow(FLOW_READY, { name: "Team notification" })];
    const response = await exportFlow(get(`/api/flows/${FLOW_READY}/export`), ctx(FLOW_READY));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="team-notification.n8n.json"');
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const text = await response.text();
    expect(text).toBe(`${JSON.stringify(COMPILED.workflow, null, 2)}\n`);
    expect(JSON.parse(text)).toEqual(COMPILED.workflow);
    expect(m.audit).toHaveBeenCalledWith(USER_A, "flow.export", FLOW_READY);
    expect(m.enforceUserLimit).toHaveBeenCalledWith("export", USER_A, 10);
  });

  it("not ready → 409 EXPORT_NOT_VALID (envelope)", async () => {
    state.tables.flows = [flow(FLOW_GEN, { status: "generating", n8n_json: null })];
    const response = await exportFlow(get(`/api/flows/${FLOW_GEN}/export`), ctx(FLOW_GEN));
    expect(response.status).toBe(409);
    expect((await json(response)).error?.code).toBe("EXPORT_NOT_VALID");
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("stored JSON that fails validateWorkflow (a planted literal recipient) → EXPORT_NOT_VALID, logged by rule only", async () => {
    const tampered = structuredClone(COMPILED.workflow) as unknown as { nodes: { type: string; parameters: Record<string, unknown> }[] };
    const slack = tampered.nodes.find((node) => node.type === "n8n-nodes-base.slack");
    if (slack === undefined) throw new Error("fixture");
    slack.parameters.channelId = { __rl: true, mode: "id", value: "C0LITERAL1" };
    state.tables.flows = [flow(FLOW_READY, { n8n_json: tampered })];
    const response = await exportFlow(get(`/api/flows/${FLOW_READY}/export`), ctx(FLOW_READY));
    expect(response.status).toBe(409);
    expect((await json(response)).error?.code).toBe("EXPORT_NOT_VALID");
    const logged = JSON.stringify(m.logInfo.mock.calls);
    expect(logged).toContain("EXPORT_NOT_VALID");
    expect(logged).not.toContain("C0LITERAL1");
    expect(m.audit).not.toHaveBeenCalled();
  });

  it.each([
    ["a planted sk-ant key", (workflow: { nodes: { type: string; parameters: Record<string, unknown> }[] }) => {
      const slack = workflow.nodes.find((node) => node.type === "n8n-nodes-base.slack");
      if (slack !== undefined) slack.parameters.text = `key sk-ant-api03-${"Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0Uv1Wx2Yz3".repeat(2)}`;
    }],
    ["an added code node", (workflow: { nodes: Record<string, unknown>[] }) => {
      workflow.nodes.push({ id: "x", name: "Run Code", type: "n8n-nodes-base.code", typeVersion: 2, position: [0, 0], parameters: { jsCode: "return []" } });
    }],
  ])("%s → EXPORT_NOT_VALID with the real validator, and from assertExportSafe alone", async (_label, mutate) => {
    const tampered = structuredClone(COMPILED.workflow) as unknown as { nodes: { type: string; parameters: Record<string, unknown> }[] };
    (mutate as (w: typeof tampered) => void)(tampered);
    state.tables.flows = [flow(FLOW_READY, { n8n_json: tampered })];
    const real = await exportFlow(get(`/api/flows/${FLOW_READY}/export`), ctx(FLOW_READY));
    expect(real.status).toBe(409);
    // With the validator forced to pass, assertExportSafe still refuses it.
    state.forceValidatorOk = true;
    const alone = await exportFlow(get(`/api/flows/${FLOW_READY}/export`), ctx(FLOW_READY));
    expect(alone.status).toBe(409);
    expect((await json(alone)).error?.code).toBe("EXPORT_NOT_VALID");
    expect(m.logInfo.mock.calls.some((call) => JSON.stringify(call).includes('"rule"'))).toBe(true);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("another user's flow → NOT_FOUND", async () => {
    state.tables.flows = [flow(FLOW_B, { user_id: USER_B, recommendation_id: REC_B })];
    expect((await exportFlow(get(`/api/flows/${FLOW_B}/export`), ctx(FLOW_B))).status).toBe(404);
  });

  it.each(["make", "bogus-platform-value"])(
    "a ready flow whose stored platform is %s → 409 EXPORT_NOT_VALID, logged with rule platform by id only, no audit (R5a-2 c, S5a-1)",
    async (stored) => {
      state.tables.flows = [flow(FLOW_READY, { platform: stored })];
      const response = await exportFlow(get(`/api/flows/${FLOW_READY}/export`), ctx(FLOW_READY));
      expect(response.status).toBe(409);
      expect((await json(response)).error?.code).toBe("EXPORT_NOT_VALID");
      expect(m.logInfo).toHaveBeenCalledWith("flows.export", { flowId: FLOW_READY, code: "EXPORT_NOT_VALID", rule: "platform" });
      expect(JSON.stringify(m.logInfo.mock.calls)).not.toContain(stored);
      expect(m.audit).not.toHaveBeenCalled();
    },
  );

  it("slug rules", () => {
    expect(exportSlug("Team Notification!")).toBe("team-notification");
    expect(exportSlug("  ")).toBe("flow");
    expect(exportSlug('a"b\r\nc')).toBe("a-b-c");
    expect(exportSlug(`${"ab ".repeat(40)}`).length).toBeLessThanOrEqual(60);
    expect(exportSlug(`${"ab ".repeat(40)}`).endsWith("-")).toBe(false);
  });
});

describe("GET /api/projects/:id/recommendations derives status from the newest flow (D-41)", () => {
  it("all four cases with one flows query", async () => {
    state.tables.analyses = [{ id: ANALYSIS_1, project_id: PROJECT_A, user_id: USER_A, status: "done", finished_at: "2026-11-27T10:00:00+00:00", started_at: "2026-11-27T09:00:00+00:00" }];
    state.tables.flows = [
      flow("f4000000-0000-4000-8000-000000000002", { recommendation_id: REC_2, status: "generating", created_at: "2026-11-27T11:00:00+00:00" }),
      flow("f4000000-0000-4000-8000-000000000031", { recommendation_id: REC_3, status: "failed", created_at: "2026-11-27T09:00:00+00:00" }),
      flow("f4000000-0000-4000-8000-000000000032", { recommendation_id: REC_3, status: "ready", created_at: "2026-11-27T10:00:00+00:00" }),
      flow("f4000000-0000-4000-8000-000000000042", { recommendation_id: REC_4, status: "failed", created_at: "2026-11-27T12:00:00+00:00" }),
      flow("f4000000-0000-4000-8000-000000000041", { recommendation_id: REC_4, status: "ready", created_at: "2026-11-27T08:00:00+00:00" }),
      flow(FLOW_B, { user_id: USER_B, recommendation_id: REC_1, status: "ready", created_at: "2026-11-28T08:00:00+00:00" }),
    ];
    const response = await getRecommendations(get(`/api/projects/${PROJECT_A}/recommendations`), ctx(PROJECT_A));
    expect(response.status).toBe(200);
    const data = recommendationsResponseSchema.parse((await json(response)).data);
    const byId = new Map(data.recommendations.map((item) => [item.id, item]));
    expect(byId.get(REC_1)).toMatchObject({ status: "new", flowId: null });
    expect(byId.get(REC_2)).toMatchObject({ status: "selected", flowId: "f4000000-0000-4000-8000-000000000002" });
    expect(byId.get(REC_3)).toMatchObject({ status: "generated", flowId: "f4000000-0000-4000-8000-000000000032" });
    expect(byId.get(REC_4)).toMatchObject({ status: "new", flowId: "f4000000-0000-4000-8000-000000000042" });
    expect(state.order.filter((step) => step === "select:flows")).toHaveLength(1);
  });
});

describe("GET /api/projects/:id/recommendations carries flows per live platform (Phase 5a, D-133, B6b)", () => {
  const A = "f6000000-0000-4000-8000-00000000000a";
  const B = "f6000000-0000-4000-8000-00000000000b";
  const C = "f6000000-0000-4000-8000-00000000000c";
  const D = "f6000000-0000-4000-8000-00000000000d";
  const E = "f6000000-0000-4000-8000-00000000000e";
  const F = "f6000000-0000-4000-8000-00000000000f";

  async function list() {
    const response = await getRecommendations(get(`/api/projects/${PROJECT_A}/recommendations`), ctx(PROJECT_A));
    expect(response.status).toBe(200);
    const data = recommendationsResponseSchema.parse((await json(response)).data);
    return new Map(data.recommendations.map((item) => [item.id, item]));
  }

  beforeEach(() => {
    state.tables.analyses = [{ id: ANALYSIS_1, project_id: PROJECT_A, user_id: USER_A, status: "done", finished_at: "2026-11-27T10:00:00+00:00", started_at: "2026-11-27T09:00:00+00:00" }];
  });

  it("no flow → []; one ready → one entry; failed then newer generating → only generating; equal created_at → larger id; one flows query", async () => {
    state.tables.flows = [
      flow(A, { recommendation_id: REC_2, status: "ready", created_at: "2026-11-27T10:00:00+00:00" }),
      flow(B, { recommendation_id: REC_3, status: "failed", created_at: "2026-11-27T10:00:00+00:00" }),
      flow(C, { recommendation_id: REC_3, status: "generating", created_at: "2026-11-27T11:00:00+00:00" }),
      flow(D, { recommendation_id: REC_4, status: "failed", created_at: "2026-11-27T12:00:00+00:00" }),
      flow(E, { recommendation_id: REC_4, status: "ready", created_at: "2026-11-27T12:00:00+00:00" }),
      flow(FLOW_B, { user_id: USER_B, recommendation_id: REC_1, status: "ready", created_at: "2026-11-28T08:00:00+00:00" }),
    ];
    const byId = await list();
    expect(byId.get(REC_1)).toMatchObject({ status: "new", flowId: null, flows: [] });
    expect(byId.get(REC_2)?.flows).toEqual([{ platform: "n8n", flowId: A, status: "ready" }]);
    expect(byId.get(REC_3)?.flows).toEqual([{ platform: "n8n", flowId: C, status: "generating" }]);
    expect(byId.get(REC_4)?.flows).toEqual([{ platform: "n8n", flowId: E, status: "ready" }]);
    // Deprecated fields keep the D-41 rule (same tie-break).
    expect(byId.get(REC_3)).toMatchObject({ status: "selected", flowId: C });
    expect(byId.get(REC_4)).toMatchObject({ status: "generated", flowId: E });
    expect(state.order.filter((step) => step === "select:flows")).toHaveLength(1);
    expect(state.selects.find((entry) => entry.table === "flows")?.columns).toContain("platform");
  });

  it("same millisecond, different microseconds: the database order wins, never a millisecond re-compare (R5a-3)", async () => {
    // E has the larger id but the OLDER microsecond timestamp; D is newer.
    state.tables.flows = [
      flow(E, { recommendation_id: REC_2, status: "failed", created_at: "2026-11-27T10:00:00.123400+00:00" }),
      flow(D, { recommendation_id: REC_2, status: "ready", created_at: "2026-11-27T10:00:00.123900+00:00" }),
    ];
    const byId = await list();
    expect(byId.get(REC_2)?.flows).toEqual([{ platform: "n8n", flowId: D, status: "ready" }]);
    expect(byId.get(REC_2)).toMatchObject({ status: "generated", flowId: D });
  });

  it("a stored non-live platform or an invalid value is skipped and logged; the list still parses; status/flowId still see it", async () => {
    state.tables.flows = [
      flow(A, { recommendation_id: REC_2, status: "ready", created_at: "2026-11-27T10:00:00+00:00" }),
      flow(B, { recommendation_id: REC_2, status: "generating", platform: "make", created_at: "2026-11-27T11:00:00+00:00" }),
      flow(C, { recommendation_id: REC_3, status: "failed", platform: "bogus", created_at: "2026-11-27T11:00:00+00:00" }),
      flow(F, { recommendation_id: REC_4, status: "ready", platform: null, created_at: "2026-11-27T11:00:00+00:00" }),
    ];
    const byId = await list();
    expect(byId.get(REC_2)?.flows).toEqual([{ platform: "n8n", flowId: A, status: "ready" }]);
    expect(byId.get(REC_2)).toMatchObject({ status: "selected", flowId: B });
    expect(byId.get(REC_3)).toMatchObject({ status: "new", flowId: C, flows: [] });
    expect(byId.get(REC_4)).toMatchObject({ status: "generated", flowId: F, flows: [] });
    expect(m.logInfo).toHaveBeenCalledWith("flows.platform_skipped", { flowId: B, known: true });
    expect(m.logInfo).toHaveBeenCalledWith("flows.platform_skipped", { flowId: C, known: false });
    expect(m.logInfo).toHaveBeenCalledWith("flows.platform_skipped", { flowId: F, known: false });
    const logged = JSON.stringify(m.logInfo.mock.calls);
    expect(logged).not.toContain("bogus");
  });
});

describe("Phase 3c read paths (contract section 11 'Phase 3c' items 7-8)", () => {
  const HOW = {
    trigger: "Starts when a new order arrives.",
    steps: ["Receive the order.", "Write a short summary.", "Post it to Slack."],
    requirements: ["A Slack workspace"],
    benefit: "Your team hears about every order right away.",
  };

  it("recommendations list carries category, sizeEstimate and howItWorks; legacy and invalid rows read safely", async () => {
    state.tables.analyses = [{ id: ANALYSIS_1, project_id: PROJECT_A, user_id: USER_A, status: "done", finished_at: "2026-11-27T10:00:00+00:00", started_at: "2026-11-27T09:00:00+00:00" }];
    const recs = state.tables.recommendations ?? [];
    Object.assign(recs[0] ?? {}, { category: "notifications", size_estimate: "quick", how_it_works: HOW });
    Object.assign(recs[1] ?? {}, { category: null, size_estimate: null, how_it_works: null });
    Object.assign(recs[2] ?? {}, { category: "billing", size_estimate: "huge", how_it_works: { ...HOW, extra: 1 } });
    const response = await getRecommendations(get(`/api/projects/${PROJECT_A}/recommendations`), ctx(PROJECT_A));
    const data = recommendationsResponseSchema.parse((await json(response)).data);
    const byId = new Map(data.recommendations.map((item) => [item.id, item]));
    expect(byId.get(REC_1)).toMatchObject({ category: "notifications", sizeEstimate: "quick", howItWorks: HOW });
    expect(byId.get(REC_2)).toMatchObject({ category: "other", sizeEstimate: null, howItWorks: null });
    expect(byId.get(REC_3)).toMatchObject({ category: "other", sizeEstimate: null, howItWorks: null });
    const select = state.selects.find((entry) => entry.table === "recommendations");
    expect(select?.columns).toContain("category");
    expect(select?.columns).toContain("how_it_works");
  });

  it("flows list: size null for generating / failed, computed level for ready; category from the recommendation; no extra query", async () => {
    Object.assign((state.tables.recommendations ?? [])[0] ?? {}, { category: "notifications" });
    state.tables.flows = [
      flow("f5000000-0000-4000-8000-000000000001", { created_at: "2026-11-27T10:01:00+00:00" }),
      flow("f5000000-0000-4000-8000-000000000002", { status: "generating", flow_spec: null, created_at: "2026-11-27T10:02:00+00:00" }),
      flow("f5000000-0000-4000-8000-000000000003", { status: "failed", error_code: "GENERATION_EXHAUSTED", created_at: "2026-11-27T10:03:00+00:00" }),
      flow("f5000000-0000-4000-8000-000000000004", { recommendation_id: REC_2, created_at: "2026-11-27T10:04:00+00:00" }),
      flow("f5000000-0000-4000-8000-000000000005", { flow_spec: { broken: true }, created_at: "2026-11-27T10:05:00+00:00" }),
    ];
    state.order = [];
    const response = await listFlows(get("/api/flows"), ctx(""));
    const { flows } = flowsResponseSchema.parse((await json(response)).data);
    const byId = new Map(flows.map((item) => [item.id, item]));
    expect(byId.get("f5000000-0000-4000-8000-000000000001")).toMatchObject({ size: flowSize(SPEC).level, category: "notifications" });
    expect(byId.get("f5000000-0000-4000-8000-000000000002")).toMatchObject({ size: null, category: "notifications" });
    expect(byId.get("f5000000-0000-4000-8000-000000000003")).toMatchObject({ size: null });
    expect(byId.get("f5000000-0000-4000-8000-000000000004")).toMatchObject({ category: "other" });
    expect(byId.get("f5000000-0000-4000-8000-000000000005")).toMatchObject({ size: null });
    // R3c-9: only the ready flow whose stored spec fails to parse is logged, by id only.
    expect(m.logInfo).toHaveBeenCalledWith("flows.list", {
      flowId: "f5000000-0000-4000-8000-000000000005",
      code: "STORED_FLOW_UNREADABLE",
    });
    expect(m.logInfo.mock.calls.filter(([scope]) => scope === "flows.list")).toHaveLength(1);
    // Same four queries as before Phase 3c (flows, recommendations, analyses, projects) plus
    // Phase 4's single flow_test_runs query for every listed flow (never one per row).
    expect(state.order.filter((step) => step.startsWith("select:"))).toEqual([
      "select:flows",
      "select:recommendations",
      "select:analyses",
      "select:projects",
      "select:flow_test_runs",
    ]);
  });

  it("flow detail: explanation and size when ready; null otherwise", async () => {
    Object.assign((state.tables.recommendations ?? [])[0] ?? {}, { category: "notifications" });
    state.tables.flows = [
      flow(FLOW_READY),
      flow(FLOW_GEN, { status: "generating", flow_spec: null, n8n_json: null, setup_checklist: null, catalog_version: null, n8n_version: null }),
    ];
    const ready = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY)))).data);
    expect(ready.category).toBe("notifications");
    expect(ready.size).toEqual(flowSize(SPEC));
    expect(ready.explanation).toEqual(explainFlow(SPEC, COMPILED.checklist));
    expect(ready.explanation?.steps.map((step) => step.nodeKey)).toEqual(["summary", "notify"]);
    const generating = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_GEN}`), ctx(FLOW_GEN)))).data);
    expect(generating).toMatchObject({ size: null, explanation: null, checklist: null, category: "notifications" });
  });

  it("an explanation that throws → the unreadable fallback (nodes, edges, checklist, size, explanation empty)", async () => {
    state.tables.flows = [flow(FLOW_READY)];
    state.explainThrows = true;
    const detail = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY)))).data);
    expect(detail).toMatchObject({ status: "ready", nodes: [], edges: [], checklist: null, size: null, explanation: null });
    expect(m.logInfo).toHaveBeenCalledWith("flows.view", { flowId: FLOW_READY, code: "STORED_FLOW_UNREADABLE" });
  });

  it.each([
    ["make", "make"],
    ["bogus-platform-value", "n8n"],
  ])(
    "a ready flow whose stored platform is %s → treated as STORED_FLOW_UNREADABLE; importVerified false (R5a-2 d)",
    async (stored, dtoPlatform) => {
      state.tables.flows = [flow(FLOW_READY, { platform: stored })];
      const response = await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY));
      expect(response.status).toBe(200);
      const detail = flowDetailSchema.parse((await json(response)).data);
      expect(detail).toMatchObject({
        status: "ready",
        platform: dtoPlatform,
        nodes: [],
        edges: [],
        checklist: null,
        size: null,
        explanation: null,
        readiness: null,
        setupGuide: null,
        importVerified: false,
      });
      expect(m.logInfo).toHaveBeenCalledWith("flows.view", { flowId: FLOW_READY, code: "STORED_FLOW_UNREADABLE" });
      expect(JSON.stringify(m.logInfo.mock.calls)).not.toContain("bogus-platform-value");
    },
  );

  it("an explanation that fails flowExplanationSchema → the unreadable fallback and the log line (D-78)", async () => {
    state.tables.flows = [flow(FLOW_READY)];
    state.explainInvalid = true;
    const detail = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY)))).data);
    expect(detail).toMatchObject({ status: "ready", nodes: [], edges: [], checklist: null, size: null, explanation: null });
    expect(m.logInfo).toHaveBeenCalledWith("flows.view", { flowId: FLOW_READY, code: "STORED_FLOW_UNREADABLE" });
  });
});

describe("Phase 3d read paths (contract section 11 'Phase 3d' B6)", () => {
  const SIGNALS = [
    { kind: "dependency", filePath: "package.json", line: null, label: "@slack/web-api" },
    { kind: "env_var", filePath: ".env.example", line: 2, label: "SLACK_BOT_TOKEN" },
    { kind: "broken" },
  ];

  it("recommendations carry readiness for a legacy row; node_types and required_credentials both count; one analysis query", async () => {
    state.tables.analyses = [
      { id: ANALYSIS_1, project_id: PROJECT_A, user_id: USER_A, status: "done", finished_at: "2026-11-27T10:00:00+00:00", started_at: "2026-11-27T09:00:00+00:00", signals: SIGNALS },
    ];
    const recs = state.tables.recommendations ?? [];
    // REC_1: legacy row (Phase 3c nulls), Slack only from required_credentials.
    Object.assign(recs[0] ?? {}, { category: null, size_estimate: null, how_it_works: null });
    // REC_2: the model listed nothing, but a gmail node needs Google.
    Object.assign(recs[1] ?? {}, { required_credentials: [], node_types: ["n8n-nodes-base.webhook", "n8n-nodes-base.gmail"] });
    // REC_3: an invalid credential name is dropped.
    Object.assign(recs[2] ?? {}, { required_credentials: ["Stripe"], node_types: ["n8n-nodes-base.webhook"] });
    state.order = [];
    const response = await getRecommendations(get(`/api/projects/${PROJECT_A}/recommendations`), ctx(PROJECT_A));
    const data = recommendationsResponseSchema.parse((await json(response)).data);
    const byId = new Map(data.recommendations.map((item) => [item.id, item]));
    expect(byId.get(REC_1)?.readiness).toEqual({ level: "ready", usesExisting: ["Slack"], extraSetup: [], newServices: [] });
    expect(byId.get(REC_2)?.readiness).toEqual({ level: "needs_setup", usesExisting: [], extraSetup: [], newServices: ["Google"] });
    expect(byId.get(REC_3)?.readiness).toEqual({ level: "ready", usesExisting: [], extraSetup: [], newServices: [] });
    expect(state.order.filter((step) => step === "select:analyses")).toHaveLength(1);
    expect(state.selects.find((entry) => entry.table === "analyses")?.columns).toBe("id, signals");
  });

  it("an analysis without stored signals → every credential reads as new (never more ready)", async () => {
    state.tables.analyses = [
      { id: ANALYSIS_1, project_id: PROJECT_A, user_id: USER_A, status: "done", finished_at: "2026-11-27T10:00:00+00:00", started_at: "2026-11-27T09:00:00+00:00", signals: "oops" },
    ];
    const data = recommendationsResponseSchema.parse(
      (await json(await getRecommendations(get(`/api/projects/${PROJECT_A}/recommendations?analysisId=${ANALYSIS_1}`), ctx(PROJECT_A)))).data,
    );
    expect(data.recommendations.find((r) => r.id === REC_1)?.readiness).toMatchObject({ level: "needs_setup", newServices: ["Slack"] });
  });

  it("flow detail carries readiness and setupGuide for ready flows (one signals select), nulls otherwise", async () => {
    (state.tables.analyses ?? []).forEach((row) => Object.assign(row, { signals: SIGNALS }));
    state.tables.flows = [
      flow(FLOW_READY),
      flow(FLOW_GEN, { status: "generating", flow_spec: null, n8n_json: null, setup_checklist: null, catalog_version: null, n8n_version: null }),
    ];
    state.order = [];
    const ready = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY)))).data);
    const required = SPEC.requiredCredentials.map((c) => c.type);
    expect(required).toContain("Slack");
    expect(ready.readiness?.usesExisting).toContain("Slack");
    expect(ready.setupGuide?.sections[0]?.id).toBe("import");
    expect(ready.setupGuide?.sections.find((s) => s.id === "credential:slackApi")).toMatchObject({
      status: "existing",
      evidence: ["@slack/web-api", "SLACK_BOT_TOKEN"],
    });
    expect(state.order.filter((step) => step === "select:analyses")).toHaveLength(2);
    expect(state.selects.filter((entry) => entry.table === "analyses").map((entry) => entry.columns)).toContain("signals");
    state.order = [];
    const generating = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_GEN}`), ctx(FLOW_GEN)))).data);
    expect(generating).toMatchObject({ readiness: null, setupGuide: null });
    expect(state.order.filter((step) => step === "select:analyses")).toHaveLength(1);
  });

  it("a forced guide build failure → both null, the log line, the rest of FlowDetail intact", async () => {
    state.tables.flows = [flow(FLOW_READY)];
    state.guideThrows = true;
    const detail = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY)))).data);
    expect(detail).toMatchObject({ status: "ready", readiness: null, setupGuide: null });
    expect(detail.nodes.length).toBeGreaterThan(0);
    expect(detail.checklist).not.toBeNull();
    expect(detail.explanation).not.toBeNull();
    expect(m.logInfo).toHaveBeenCalledWith("flows.view", { flowId: FLOW_READY, code: "SETUP_GUIDE_UNREADABLE" });
  });

  it("the unreadable fallback also nulls readiness and setupGuide", async () => {
    state.tables.flows = [flow(FLOW_READY)];
    state.explainThrows = true;
    const detail = flowDetailSchema.parse((await json(await getFlow(get(`/api/flows/${FLOW_READY}`), ctx(FLOW_READY)))).data);
    expect(detail).toMatchObject({ readiness: null, setupGuide: null, checklist: null });
  });
});
