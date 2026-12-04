import { buildTestRun, buildTestSpec, createDeadline, simulate } from "@/lib/simulator";
import { audit } from "@/server/audit";
import { requireSameOrigin, requireUser } from "@/server/auth";
import { getFlowForUser } from "@/server/flows/data";
import {
  getLatestTestRun,
  insertUserTestRun,
  storeTestSpecIfMissing,
} from "@/server/flows/test-runs";
import { ApiError, ok, parseParams, withApi, type RouteContext } from "@/server/http";
import { logServerInfo } from "@/server/log";
import { RATE_LIMITS, enforceUserLimit } from "@/server/rate-limit";
import { jsonValueSchema, setupChecklistSchema } from "@/schemas/flow";
import { flowSpecSchema } from "@/schemas/flowspec";
import { idParamSchema } from "@/schemas/project";
import { testRunSchema, testSpecSchema, type TestRunResponse } from "@/schemas/test-run";

/**
 * Phase 4 test API (contract section 6, D-108). No model call, no GitHub
 * call, no daily cap. A run never changes the flow's status, `n8n_json`, or
 * the export.
 */

export const NOT_READY_MESSAGE = "Only a ready flow can be tested.";

/** GET /api/flows/:id/test → `{ testRun }`: the newest run in full, or null. General 120/min limit. */
export const GET = withApi<{ id: string }>("flows.test.get", async (_request, context: RouteContext<{ id: string }>) => {
  const user = await requireUser();
  await enforceUserLimit("flows.test.get", user.id);
  const { id } = parseParams(idParamSchema, await context.params);
  const row = await getFlowForUser(user.id, id);
  if (row === null) throw new ApiError("NOT_FOUND");
  const body: TestRunResponse = { testRun: await getLatestTestRun(user.id, row.id) };
  return ok(body);
});

/**
 * POST /api/flows/:id/test (no body) → `{ testRun }` 201. Order: session →
 * Origin → 10/min (route `test`) → :id → owned (NOT_FOUND) → ready with a
 * spec (VALIDATION_ERROR) → stored spec and TestSpec parse (INTERNAL,
 * logged) → a Phase 3 flow gets its TestSpec built and stored → simulate →
 * build the run (secret redaction) → insert (`source = user`, newest 10
 * kept) → audit `flow.test`.
 */
export const POST = withApi<{ id: string }>("flows.test", async (request, context: RouteContext<{ id: string }>) => {
  const user = await requireUser();
  requireSameOrigin(request);
  await enforceUserLimit("test", user.id, RATE_LIMITS.heavy);
  const { id } = parseParams(idParamSchema, await context.params);
  const row = await getFlowForUser(user.id, id);
  if (row === null) throw new ApiError("NOT_FOUND");
  if (row.status !== "ready" || row.flow_spec === null) throw new ApiError("VALIDATION_ERROR", NOT_READY_MESSAGE);

  const spec = flowSpecSchema.safeParse(row.flow_spec);
  const checklist = setupChecklistSchema.safeParse(row.setup_checklist);
  const storedTestSpec = row.test_spec === null ? null : testSpecSchema.safeParse(row.test_spec);
  if (!spec.success || !checklist.success || (storedTestSpec !== null && !storedTestSpec.success)) {
    logServerInfo("flow.test_failed", { flowId: row.id, code: "STORED_FLOW_UNREADABLE" });
    throw new ApiError("INTERNAL");
  }

  // S4-1: one 5 s budget for building a missing TestSpec and running it.
  const deadline = createDeadline(() => Date.now());
  let testSpec;
  if (storedTestSpec === null) {
    // Phase 3 flows (D-108): no payload field names are kept, so none are used.
    testSpec = buildTestSpec(spec.data, [], { deadline });
    // A TestSpec cut short by the budget is used once but not stored; the next run builds it again.
    if (!deadline.expired()) await storeTestSpecIfMissing(user.id, row.id, jsonValueSchema.parse(testSpec));
  } else {
    testSpec = storedTestSpec.data;
  }

  const result = simulate(spec.data, testSpec, { deadline });
  if (result.error === "internal") logServerInfo("flow.test_failed", { flowId: row.id, code: "SIMULATOR_INTERNAL" });
  const built = buildTestRun({ spec: spec.data, testSpec, result, checklist: checklist.data, source: "user" });
  if (built.redacted > 0) logServerInfo("flow.test_redacted", { flowId: row.id, count: built.redacted });
  if (built.droppedCases > 0) logServerInfo("flow.test_capped", { flowId: row.id, count: built.droppedCases });

  const { level, passed, source, simulatorVersion, ...results } = built.run;
  const inserted = await insertUserTestRun({
    flowId: row.id,
    userId: user.id,
    level,
    passed,
    source,
    simulatorVersion,
    results: jsonValueSchema.parse(results),
  });
  await audit(user.id, "flow.test", row.id);
  const testRun = testRunSchema.parse({ ...built.run, id: inserted.id, createdAt: inserted.createdAt });
  const body: TestRunResponse = { testRun };
  return ok(body, 201);
});
