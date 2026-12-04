import "server-only";

import { z } from "zod";

import { insertTestRunRow } from "@/lib/jobs/test-runs";
import type { TestRunInsert } from "@/lib/jobs/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { toIso } from "@/server/db-rows";
import { logServerInfo } from "@/server/log";
import type { JsonValue } from "@/schemas/flow";
import {
  testLevelSchema,
  testRunSchema,
  testRunSourceSchema,
  testRunSummarySchema,
  type TestLevel,
  type TestRun,
  type TestRunSummary,
} from "@/schemas/test-run";

/**
 * Phase 4 test run storage (contract sections 5 and 6, D-107, D-108). Reads
 * use the user's session (RLS owner-only select) and always filter by user
 * id as well; writes use the service role, scoped to the owner's flow.
 * `results` holds the TestRun body without its column fields. Errors carry
 * table names and codes only.
 */

const RUN_COLUMNS = "id, flow_id, level, passed, source, simulator_version, results, created_at";

const runRowSchema = z.object({
  id: z.uuid(),
  flow_id: z.uuid(),
  level: testLevelSchema,
  passed: z.boolean(),
  source: testRunSourceSchema,
  simulator_version: z.string(),
  results: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});
type RunRow = z.infer<typeof runRowSchema>;

function failed(what: string, error: { code?: string } | null): never {
  throw new Error(`${what} failed: ${error?.code ?? "unknown"}`);
}

function columnsOf(row: RunRow) {
  return {
    id: row.id,
    level: row.level,
    passed: row.passed,
    source: row.source,
    createdAt: toIso(row.created_at),
  };
}

/** The full TestRun of a stored row, or null (logged by id) when it does not parse. */
export function testRunFromRow(row: RunRow): TestRun | null {
  const parsed = testRunSchema.safeParse({ ...row.results, ...columnsOf(row), simulatorVersion: row.simulator_version });
  if (!parsed.success) {
    logServerInfo("flows.test", { flowId: row.flow_id, code: "STORED_TEST_RUN_UNREADABLE" });
    return null;
  }
  return parsed.data;
}

/** The extended summary of a stored row (columns plus the counts in `results`), or null when unreadable. */
export function summaryFromRow(row: RunRow): TestRunSummary | null {
  const r = row.results;
  const parsed = testRunSummarySchema.safeParse({
    ...columnsOf(row),
    error: r.error,
    caseCount: r.caseCount,
    failedCaseCount: r.failedCaseCount,
    coverage: r.coverage,
    problemCount: r.problemCount,
    warningCount: r.warningCount,
  });
  if (!parsed.success) {
    logServerInfo("flows.test", { flowId: row.flow_id, code: "STORED_TEST_RUN_UNREADABLE" });
    return null;
  }
  return parsed.data;
}

async function newestRunRow(userId: string, flowId: string): Promise<RunRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("flow_test_runs")
    .select(RUN_COLUMNS)
    .eq("user_id", userId)
    .eq("flow_id", flowId)
    // Same order as the retention delete (R4-8): newest first, id breaks ties.
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1);
  if (error !== null) failed("flow_test_runs select", error);
  const rows = z.array(runRowSchema).parse(data ?? []);
  return rows[0] ?? null;
}

/** GET /api/flows/:id/test: the newest run in full, or null. */
export async function getLatestTestRun(userId: string, flowId: string): Promise<TestRun | null> {
  const row = await newestRunRow(userId, flowId);
  return row === null ? null : testRunFromRow(row);
}

/** `FlowDetail.latestTestRun`: one extra select. */
export async function getLatestTestRunSummary(userId: string, flowId: string): Promise<TestRunSummary | null> {
  const row = await newestRunRow(userId, flowId);
  return row === null ? null : summaryFromRow(row);
}

export interface TestTag {
  level: TestLevel;
  passed: boolean;
}

/** `GET /api/flows`: the newest run's level and verdict per listed flow, in ONE query. */
export async function latestTestTags(userId: string, flowIds: readonly string[]): Promise<Map<string, TestTag>> {
  const out = new Map<string, TestTag>();
  if (flowIds.length === 0) return out;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("flow_test_runs")
    .select("id, flow_id, level, passed, created_at")
    .eq("user_id", userId)
    .in("flow_id", [...flowIds])
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error !== null) failed("flow_test_runs select", error);
  const rows = z
    .array(z.object({ flow_id: z.uuid(), level: testLevelSchema, passed: z.boolean(), created_at: z.string() }))
    .parse(data ?? []);
  for (const row of rows) {
    if (!out.has(row.flow_id)) out.set(row.flow_id, { level: row.level, passed: row.passed });
  }
  return out;
}

/**
 * Phase 3 flows (D-108): stores the TestSpec built on the first test run.
 * Only fills an empty `test_spec` of the user's own ready flow.
 */
export async function storeTestSpecIfMissing(userId: string, flowId: string, testSpec: JsonValue): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin
    .from("flows")
    .update({ test_spec: testSpec })
    .eq("id", flowId)
    .eq("user_id", userId)
    .eq("status", "ready")
    .is("test_spec", null);
  if (error !== null) failed("flows update", error);
}

/** Inserts a run (service role) and applies the keep-newest-10 retention. */
export async function insertUserTestRun(row: TestRunInsert): Promise<{ id: string; createdAt: string }> {
  const inserted = await insertTestRunRow(createAdminClient(), row);
  return { id: inserted.id, createdAt: toIso(inserted.createdAt) };
}
