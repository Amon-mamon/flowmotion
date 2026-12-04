// @vitest-environment node
/**
 * Phase 4 test API (contract section 6, D-108; section 11 "Phase 4" B8, B9
 * "Routes"): GET / POST /api/flows/:id/test. Check order, owner scoping, a
 * Phase 3 flow gets its TestSpec built and stored, `source = user`, keep the
 * newest 10, audit `flow.test`, no model or GitHub call.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { compileFlow } from "@/lib/compiler";
import { checkFlowSpec } from "@/lib/flowspec";
import { deriveFlowSpecDraft } from "@/lib/generation/fake";
import { flowSpecDraftSchema, type FlowSpec } from "@/schemas/flowspec";
import { testRunResponseSchema, testSpecSchema } from "@/schemas/test-run";

import { adminFrom } from "./helpers/fake-admin";
import { tablesFrom, type Tables } from "./helpers/fake-tables";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FLOW = "f1000000-0000-4000-8000-000000000001";
const FLOW_B = "f1000000-0000-4000-8000-00000000000b";
const FLOW_GEN = "f1000000-0000-4000-8000-000000000002";
const REC = "e0000000-0000-4000-8000-000000000001";

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  order: [] as string[],
}));

const m = vi.hoisted(() => ({
  getUser: vi.fn(),
  enforceUserLimit: vi.fn(async (route: string) => {
    state.order.push(`limit:${route}`);
  }),
  audit: vi.fn(async () => undefined),
  logInfo: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/env.server", () => ({ getServerEnv: () => ({ APP_URL: "https://app.example.com" }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: m.getUser },
    from: (table: string) => {
      state.order.push(`select:${table}`);
      return tablesFrom(state.tables as Tables)(table);
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const client = adminFrom(state.tables);
    return {
      from: (table: string) => {
        state.order.push(`admin:${table}`);
        return client.from(table);
      },
    };
  },
}));
vi.mock("@/server/rate-limit", () => ({
  RATE_LIMITS: { api: 120, heavy: 10, auth: 20, webhook: 60 },
  enforceUserLimit: m.enforceUserLimit,
  enforceIpLimit: vi.fn(async () => undefined),
}));
vi.mock("@/server/audit", () => ({ audit: m.audit }));
vi.mock("@/server/log", () => ({ logServerInfo: m.logInfo, logServerError: vi.fn() }));

import { GET, POST } from "@/app/api/flows/[id]/test/route";

function readySpec(): FlowSpec {
  const checked = checkFlowSpec(
    flowSpecDraftSchema.parse(deriveFlowSpecDraft('<recommendation>\n{"trigger_kind":"webhook"}\n</recommendation>')),
    null,
  );
  if (!checked.ok) throw new Error("fixture spec must pass");
  return checked.spec;
}
const SPEC = readySpec();
const COMPILED = compileFlow(SPEC);

const flowRow = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  user_id: USER_A,
  recommendation_id: REC,
  name: SPEC.name,
  status: "ready",
  error_code: null,
  created_at: "2026-11-27T10:00:00+00:00",
  flow_spec: structuredClone(SPEC),
  n8n_json: structuredClone(COMPILED.workflow),
  setup_checklist: structuredClone(COMPILED.checklist),
  catalog_version: "x",
  n8n_version: "x",
  test_spec: null,
  platform: "n8n",
  ...overrides,
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (id: string, origin: string | null = "https://app.example.com") =>
  new Request(`https://app.example.com/api/flows/${id}/test`, {
    method: "POST",
    headers: origin === null ? {} : { origin },
  });
const get = (id: string) => new Request(`https://app.example.com/api/flows/${id}/test`);

async function body(response: Response) {
  return (await response.json()) as { ok: boolean; data?: unknown; error?: { code: string; message: string } };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getUser.mockResolvedValue({ data: { user: { id: USER_A } }, error: null });
  state.order = [];
  state.tables = {
    flows: [flowRow(FLOW), flowRow(FLOW_B, { user_id: USER_B }), flowRow(FLOW_GEN, { status: "generating", flow_spec: null })],
    flow_test_runs: [],
  };
  vi.stubGlobal("fetch", m.fetch);
});

describe("POST /api/flows/:id/test", () => {
  it("Phase 3 flow: builds and stores the TestSpec, runs, stores a user run, audits flow.test, 201", async () => {
    const response = await POST(post(FLOW), ctx(FLOW));
    expect(response.status).toBe(201);
    const parsed = testRunResponseSchema.parse((await body(response)).data);
    expect(parsed.testRun).not.toBeNull();
    expect(parsed.testRun).toMatchObject({ source: "user", passed: true, error: null });
    const stored = state.tables.flows!.find((row) => row.id === FLOW)!;
    expect(testSpecSchema.safeParse(stored.test_spec).success).toBe(true);
    expect(stored.status).toBe("ready");
    expect(stored.n8n_json).toEqual(COMPILED.workflow);
    const runs = state.tables.flow_test_runs!;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ flow_id: FLOW, user_id: USER_A, source: "user", simulator_version: "1", level: parsed.testRun!.level });
    expect(runs[0]!.results).not.toHaveProperty("level");
    expect(runs[0]!.results).not.toHaveProperty("source");
    expect(parsed.testRun!.id).toBe(runs[0]!.id);
    expect(m.audit).toHaveBeenCalledWith(USER_A, "flow.test", FLOW);
    expect(m.enforceUserLimit).toHaveBeenCalledWith("test", USER_A, 10);
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("a stored TestSpec is reused and not rewritten", async () => {
    await POST(post(FLOW), ctx(FLOW));
    const first = structuredClone(state.tables.flows!.find((row) => row.id === FLOW)!.test_spec);
    state.order = [];
    await POST(post(FLOW), ctx(FLOW));
    expect(state.tables.flows!.find((row) => row.id === FLOW)!.test_spec).toEqual(first);
    expect(state.order.filter((step) => step === "admin:flows")).toEqual([]);
  });

  it("check order: Origin before the limit; another user's flow NOT_FOUND; a generating flow VALIDATION_ERROR", async () => {
    const noOrigin = await POST(post(FLOW, "https://evil.example"), ctx(FLOW));
    expect(noOrigin.status).toBe(403);
    expect(m.enforceUserLimit).not.toHaveBeenCalled();

    const other = await POST(post(FLOW_B), ctx(FLOW_B));
    expect(other.status).toBe(404);
    expect((await body(other)).error?.code).toBe("NOT_FOUND");

    const generating = await POST(post(FLOW_GEN), ctx(FLOW_GEN));
    expect(generating.status).toBe(400);
    expect((await body(generating)).error).toEqual({ code: "VALIDATION_ERROR", message: "Only a ready flow can be tested." });

    const badId = await POST(post("nope"), ctx("nope"));
    expect(badId.status).toBe(404); // parseParams: a malformed id is NOT_FOUND
    expect(state.tables.flow_test_runs).toHaveLength(0);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("R4-2: a ready deep-path flow (httpRequest → splitOut → splitOut a.b.c.d.e.f) gets a run, never a 500", async () => {
    const checked = checkFlowSpec({
      version: 1,
      name: "Deep rows",
      description: "Reads nested rows from the app.",
      nodes: [
        { key: "start", nodeType: "n8n-nodes-base.manualTrigger", label: "Start", params: {} },
        { key: "fetch", nodeType: "n8n-nodes-base.httpRequest", label: "Fetch", params: { method: "GET", baseUrl: "YOUR_APP_URL", path: "/rows" } },
        { key: "rows", nodeType: "n8n-nodes-base.splitOut", label: "Rows", params: { field: "items" } },
        { key: "list", nodeType: "n8n-nodes-base.splitOut", label: "List", params: { field: "a.b.c.d.e.f" } },
      ],
      edges: [
        { from: "start", to: "fetch" },
        { from: "fetch", to: "rows" },
        { from: "rows", to: "list" },
      ],
    }, null);
    if (!checked.ok) throw new Error("deep fixture must pass");
    const compiled = compileFlow(checked.spec);
    Object.assign(state.tables.flows![0]!, {
      flow_spec: structuredClone(checked.spec),
      n8n_json: structuredClone(compiled.workflow),
      setup_checklist: structuredClone(compiled.checklist),
    });
    const response = await POST(post(FLOW), ctx(FLOW));
    expect(response.status).toBe(201);
    expect(testSpecSchema.safeParse(state.tables.flows![0]!.test_spec).success).toBe(true);
  });

  it("no session → 401 before anything else", async () => {
    m.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await POST(post(FLOW), ctx(FLOW))).status).toBe(401);
    expect(m.enforceUserLimit).not.toHaveBeenCalled();
  });

  it("an unreadable stored spec → INTERNAL, logged by id and code only", async () => {
    state.tables.flows![0]!.flow_spec = { version: 1, nodes: "broken" };
    const response = await POST(post(FLOW), ctx(FLOW));
    expect(response.status).toBe(500);
    expect(m.logInfo).toHaveBeenCalledWith("flow.test_failed", { flowId: FLOW, code: "STORED_FLOW_UNREADABLE" });
    state.tables.flows![0]!.flow_spec = structuredClone(SPEC);
    state.tables.flows![0]!.test_spec = { version: 9 };
    expect((await POST(post(FLOW), ctx(FLOW))).status).toBe(500);
  });

  it("retention keeps exactly the newest 10 runs of the flow (other flows untouched)", async () => {
    state.tables.flow_test_runs!.push({ id: "00000000-0000-4000-8000-0000000000bb", flow_id: FLOW_B, user_id: USER_B, created_at: "2026-01-01T00:00:00.000Z" });
    const ids: string[] = [];
    for (let index = 0; index < 12; index += 1) {
      const parsed = testRunResponseSchema.parse((await body(await POST(post(FLOW), ctx(FLOW)))).data);
      ids.push(parsed.testRun!.id);
    }
    const mine = state.tables.flow_test_runs!.filter((row) => row.flow_id === FLOW);
    expect(mine).toHaveLength(10);
    // R4-8: the survivors are the last 10 inserted, not any 10.
    expect(mine.map((row) => row.id).sort()).toEqual(ids.slice(2).sort());
    expect(state.tables.flow_test_runs!.filter((row) => row.flow_id === FLOW_B)).toHaveLength(1);
  });
});

describe("GET /api/flows/:id/test", () => {
  it("null when the flow has no run; the newest of several otherwise; general limit", async () => {
    const empty = await GET(get(FLOW), ctx(FLOW));
    expect(empty.status).toBe(200);
    expect((await body(empty)).data).toEqual({ testRun: null });
    expect(m.enforceUserLimit).toHaveBeenCalledWith("flows.test.get", USER_A);

    await POST(post(FLOW), ctx(FLOW));
    const second = testRunResponseSchema.parse((await body(await POST(post(FLOW), ctx(FLOW)))).data);
    const latest = testRunResponseSchema.parse((await body(await GET(get(FLOW), ctx(FLOW)))).data);
    expect(latest.testRun?.id).toBe(second.testRun?.id);
    expect(latest.testRun).toEqual(second.testRun);
  });

  it("another user's flow → NOT_FOUND", async () => {
    expect((await GET(get(FLOW_B), ctx(FLOW_B))).status).toBe(404);
  });
});
