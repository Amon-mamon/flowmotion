import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { TEST_RUNS_KEPT, type TestRunInsert } from "@/lib/jobs/types";

/**
 * Phase 4 (D-107, contract section 5): writes one `flow_test_runs` row with
 * the service-role client, then deletes that flow's runs beyond the newest
 * 10. Shared by the worker (`source = generation`) and the test route
 * (`source = user`). Runtime-neutral. Errors carry the database code only.
 */

const idRowsSchema = z.array(z.object({ id: z.uuid() }));
/** Upper bound of old rows read for the retention delete. */
const RETENTION_SCAN = 200;

export class TestRunWriteError extends Error {
  constructor(what: string, code: string | undefined) {
    super(`${what} failed: ${code ?? "unknown"}`);
    this.name = "TestRunWriteError";
  }
}

export async function insertTestRunRow(
  client: SupabaseClient,
  row: TestRunInsert,
): Promise<{ id: string; createdAt: string }> {
  const { data, error } = await client
    .from("flow_test_runs")
    .insert({
      flow_id: row.flowId,
      user_id: row.userId,
      level: row.level,
      passed: row.passed,
      source: row.source,
      simulator_version: row.simulatorVersion,
      results: row.results,
    })
    .select("id, created_at")
    .single();
  if (error !== null) throw new TestRunWriteError("flow_test_runs insert", error.code);
  const inserted = z.object({ id: z.uuid(), created_at: z.string() }).parse(data);

  const old = await client
    .from("flow_test_runs")
    .select("id")
    .eq("flow_id", row.flowId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(TEST_RUNS_KEPT, TEST_RUNS_KEPT + RETENTION_SCAN - 1);
  if (old.error !== null) throw new TestRunWriteError("flow_test_runs retention select", old.error.code);
  const ids = idRowsSchema.parse(old.data ?? []).map((item) => item.id);
  if (ids.length > 0) {
    const removed = await client.from("flow_test_runs").delete().eq("flow_id", row.flowId).in("id", ids);
    if (removed.error !== null) throw new TestRunWriteError("flow_test_runs retention delete", removed.error.code);
  }
  return { id: inserted.id, createdAt: inserted.created_at };
}
