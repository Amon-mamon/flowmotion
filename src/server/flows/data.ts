import "server-only";

import { z } from "zod";

import { flowSize } from "@/lib/explain/size";
import { parseStoredSignals } from "@/lib/services/detect";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { toIso, type RecommendationFlows } from "@/server/db-rows";
import { latestTestTags } from "@/server/flows/test-runs";
import { ApiError } from "@/server/http";
import { logServerInfo } from "@/server/log";
import type { Signal } from "@/schemas/analysis";
import { jobErrorCodeSchema } from "@/schemas/api";
import { flowStatusSchema, type FlowSummary } from "@/schemas/flow";
import { flowSpecSchema } from "@/schemas/flowspec";
import { PLATFORM_IDS, PLATFORM_LABELS, isLivePlatform, platformIdSchema, type LivePlatformId, type PlatformId } from "@/schemas/platform";
import { automationCategorySchema, type AutomationCategory, type AutomationSize } from "@/schemas/recommendation";

/**
 * Flow data access (contract sections 5 and 6, Phase 3b). Reads use the
 * user's session (RLS owner-only select) and always filter by user id as
 * well; inserts and the cleanup of a lost race use the service role.
 * `jobs.state` is never read here. Errors carry table names and codes only.
 */

/** Postgres unique_violation. */
const UNIQUE_VIOLATION = "23505";

/** Phase 5a (OQ-51 = A): one active flow per recommendation per platform. */
export function flowExistsMessage(platform: LivePlatformId): string {
  return `A flow for ${PLATFORM_LABELS[platform]} already exists for this recommendation.`;
}
export const ONE_ANALYSIS_MESSAGE = "Choose recommendations from one analysis.";
export const RECONNECT_TO_GENERATE = "Reconnect GitHub to generate flows";
export const FLOWS_LIST_LIMIT = 20;

const timestamp = z.string();

export const FLOW_SUMMARY_COLUMNS = "id, user_id, recommendation_id, name, status, error_code, created_at";
export const FLOW_DETAIL_COLUMNS = `${FLOW_SUMMARY_COLUMNS}, flow_spec, n8n_json, setup_checklist, catalog_version, n8n_version, test_spec, platform`;
/** GET /api/flows also reads `flow_spec` to compute `size` for ready flows (Phase 3c). */
export const FLOW_LIST_COLUMNS = `${FLOW_SUMMARY_COLUMNS}, flow_spec, platform`;

export const flowSummaryRowSchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  recommendation_id: z.uuid(),
  name: z.string(),
  status: flowStatusSchema,
  error_code: z.string().nullable(),
  created_at: timestamp,
});
export type FlowSummaryRow = z.infer<typeof flowSummaryRowSchema>;

export const flowListRowSchema = flowSummaryRowSchema.extend({
  flow_spec: z.unknown().nullable(),
  /**
   * Phase 5a (D-129, R5a-1): flows.platform as stored text. `listPlatform`
   * maps a missing or invalid value to "n8n" (logged by flow id only), so
   * one bad row never fails the whole list.
   */
  platform: z.unknown().optional(),
});
export type FlowListRow = z.infer<typeof flowListRowSchema>;

export const flowDetailRowSchema = flowSummaryRowSchema.extend({
  flow_spec: z.unknown().nullable(),
  n8n_json: z.unknown().nullable(),
  setup_checklist: z.unknown().nullable(),
  catalog_version: z.string().nullable(),
  n8n_version: z.string().nullable(),
  /** Phase 4 (D-107): null for Phase 3 flows until their first test run. */
  test_spec: z.unknown().nullable().default(null),
  /**
   * Phase 5a (D-118): stored text, resolved with `resolvePlatform` by the
   * readers (an unknown or not-live value fails closed there, never here).
   */
  platform: z.string(),
});
export type FlowDetailRow = z.infer<typeof flowDetailRowSchema>;

/** The ids and repo name a flow DTO carries besides the flow row. */
export interface FlowLinks {
  analysisId: string;
  projectId: string;
  repoFullName: string;
  /** Phase 3c: the recommendation's category (null column → "other"). */
  category: AutomationCategory;
}

function failed(what: string, error: { code?: string } | null): never {
  throw new Error(`${what} failed: ${error?.code ?? "unknown"}`);
}

export function parseJobErrorCode(value: string | null) {
  const parsed = jobErrorCodeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function getFlowForUser(userId: string, flowId: string): Promise<FlowDetailRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("flows")
    .select(FLOW_DETAIL_COLUMNS)
    .eq("user_id", userId)
    .eq("id", flowId)
    .maybeSingle();
  if (error !== null) failed("flow select", error);
  return data === null ? null : flowDetailRowSchema.parse(data);
}

/**
 * Links for several flows in a constant number of queries (recommendations,
 * analyses, projects; never one per flow). Flows whose chain is missing are
 * absent from the map.
 */
export async function linksForFlows(
  userId: string,
  rows: readonly { id: string; recommendation_id: string }[],
): Promise<Map<string, FlowLinks>> {
  const out = new Map<string, FlowLinks>();
  if (rows.length === 0) return out;
  const supabase = await createClient();
  const recIds = [...new Set(rows.map((row) => row.recommendation_id))];
  const recs = await supabase
    .from("recommendations")
    .select("id, analysis_id, category")
    .eq("user_id", userId)
    .in("id", recIds);
  if (recs.error !== null) failed("recommendations select", recs.error);
  const recRows = z
    .array(
      z.object({
        id: z.uuid(),
        analysis_id: z.uuid(),
        category: automationCategorySchema.catch("other"),
      }),
    )
    .parse(recs.data ?? []);
  const analysisIds = [...new Set(recRows.map((row) => row.analysis_id))];
  if (analysisIds.length === 0) return out;
  const analyses = await supabase
    .from("analyses")
    .select("id, project_id")
    .eq("user_id", userId)
    .in("id", analysisIds);
  if (analyses.error !== null) failed("analyses select", analyses.error);
  const analysisRows = z.array(z.object({ id: z.uuid(), project_id: z.uuid() })).parse(analyses.data ?? []);
  const projectIds = [...new Set(analysisRows.map((row) => row.project_id))];
  if (projectIds.length === 0) return out;
  const projects = await supabase
    .from("projects")
    .select("id, repo_full_name")
    .eq("user_id", userId)
    .in("id", projectIds);
  if (projects.error !== null) failed("projects select", projects.error);
  const projectRows = z.array(z.object({ id: z.uuid(), repo_full_name: z.string() })).parse(projects.data ?? []);

  const analysisOf = new Map(recRows.map((row) => [row.id, row.analysis_id]));
  const categoryOf = new Map(recRows.map((row) => [row.id, row.category]));
  const projectOf = new Map(analysisRows.map((row) => [row.id, row.project_id]));
  const repoOf = new Map(projectRows.map((row) => [row.id, row.repo_full_name]));
  for (const row of rows) {
    const analysisId = analysisOf.get(row.recommendation_id);
    const projectId = analysisId === undefined ? undefined : projectOf.get(analysisId);
    const repoFullName = projectId === undefined ? undefined : repoOf.get(projectId);
    if (analysisId !== undefined && projectId !== undefined && repoFullName !== undefined) {
      out.set(row.id, {
        analysisId,
        projectId,
        repoFullName,
        category: categoryOf.get(row.recommendation_id) ?? "other",
      });
    }
  }
  return out;
}

/**
 * Phase 3c (D-73): the computed size level of a ready flow; null otherwise or
 * when the spec is unreadable (logged by id only, R3c-9). Accepted: a spec
 * that parses but whose `explainFlow` throws shows a size here while the
 * detail page shows it unreadable; both are "never expected" cases.
 */
export function summarySize(row: Pick<FlowListRow, "id" | "status" | "flow_spec">): AutomationSize | null {
  if (row.status !== "ready") return null;
  const parsed = flowSpecSchema.safeParse(row.flow_spec);
  if (!parsed.success) {
    logServerInfo("flows.list", { flowId: row.id, code: "STORED_FLOW_UNREADABLE" });
    return null;
  }
  return flowSize(parsed.data).level;
}

/**
 * Contract section 6 (R5a-1): a list row whose stored platform fails
 * platformIdSchema reads "n8n" and is logged by code (flow id only, never
 * the stored value); it never fails the list. A missing column (pre-5a row)
 * reads "n8n" without a log line.
 */
export function listPlatform(row: Pick<FlowListRow, "id" | "platform">): PlatformId {
  if (row.platform === undefined) return "n8n";
  const parsed = platformIdSchema.safeParse(row.platform);
  if (parsed.success) return parsed.data;
  logServerInfo("flows.list", { flowId: row.id, code: "PLATFORM_UNREADABLE" });
  return "n8n";
}

/** GET /api/flows: the user's flows, newest first, at most 20. */
export async function listFlowSummaries(userId: string): Promise<FlowSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("flows")
    .select(FLOW_LIST_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(FLOWS_LIST_LIMIT);
  if (error !== null) failed("flows select", error);
  const rows = z.array(flowListRowSchema).parse(data ?? []);
  const links = await linksForFlows(userId, rows);
  // Phase 4: newest run per listed flow, one query (never one per row).
  const tags = await latestTestTags(
    userId,
    rows.map((row) => row.id),
  );
  const out: FlowSummary[] = [];
  for (const row of rows) {
    const link = links.get(row.id);
    if (link === undefined) continue;
    out.push({
      id: row.id,
      recommendationId: row.recommendation_id,
      analysisId: link.analysisId,
      projectId: link.projectId,
      repoFullName: link.repoFullName,
      name: row.name,
      status: row.status,
      errorCode: parseJobErrorCode(row.error_code),
      createdAt: toIso(row.created_at),
      category: link.category,
      size: summarySize(row),
      testLevel: row.status === "ready" ? (tags.get(row.id)?.level ?? null) : null,
      // R4-7: like testLevel, only a ready flow reports a verdict.
      testPassed: row.status === "ready" ? (tags.get(row.id)?.passed ?? null) : null,
      platform: listPlatform(row),
    });
  }
  return out;
}

/**
 * The flows of every recommendation in a list in ONE query (D-41), never one
 * per row. Returns recommendation id → { newest flow of any platform (for the
 * deprecated status / flowId), newest flow per live platform in PLATFORM_IDS
 * order (D-133) }. A row whose stored platform is not live or fails
 * platformIdSchema is left out of `flows` and logged (id only), never fails
 * the list.
 */
export async function newestFlowsByRecommendation(
  userId: string,
  recommendationIds: readonly string[],
): Promise<Map<string, RecommendationFlows>> {
  const out = new Map<string, RecommendationFlows>();
  if (recommendationIds.length === 0) return out;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("flows")
    .select("id, recommendation_id, status, created_at, platform")
    .eq("user_id", userId)
    .in("recommendation_id", [...recommendationIds])
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error !== null) failed("flows select", error);
  const rows = z
    .array(
      z.object({
        id: z.uuid(),
        recommendation_id: z.uuid(),
        status: flowStatusSchema,
        created_at: timestamp,
        platform: z.unknown(),
      }),
    )
    .parse(data ?? []);
  type Candidate = { id: string; status: (typeof rows)[number]["status"] };
  const newest = new Map<string, Candidate>();
  const perPlatform = new Map<string, Map<LivePlatformId, Candidate>>();
  for (const row of rows) {
    // R5a-3: rows arrive in the database order (created_at desc, id desc,
    // microsecond precision), so the FIRST row seen per recommendation and
    // per (recommendation, platform) is the newest. No JS re-compare: a
    // millisecond Date.parse could override the microsecond DB order.
    const candidate: Candidate = { id: row.id, status: row.status };
    if (!newest.has(row.recommendation_id)) newest.set(row.recommendation_id, candidate);
    const platform = platformIdSchema.safeParse(row.platform);
    if (!platform.success || !isLivePlatform(platform.data)) {
      logServerInfo("flows.platform_skipped", { flowId: row.id, known: platform.success });
      continue;
    }
    const byPlatform = perPlatform.get(row.recommendation_id) ?? new Map<LivePlatformId, Candidate>();
    if (!byPlatform.has(platform.data)) byPlatform.set(platform.data, candidate);
    perPlatform.set(row.recommendation_id, byPlatform);
  }
  for (const [recommendationId, top] of newest) {
    const byPlatform = perPlatform.get(recommendationId);
    const flows = PLATFORM_IDS.flatMap((id) => {
      if (!isLivePlatform(id)) return [];
      const entry = byPlatform?.get(id);
      return entry === undefined ? [] : [{ platform: id, flowId: entry.id, status: entry.status }];
    });
    out.set(recommendationId, { newest: { id: top.id, status: top.status }, flows });
  }
  return out;
}

// --- POST /api/recommendations/generate -----------------------------------------

export const generateRecommendationRowSchema = z.object({
  id: z.uuid(),
  analysis_id: z.uuid(),
  title: z.string(),
  /** Phase 5a (D-128): for the compatibility check; stored text, checked by platformSupportOf. */
  trigger_kind: z.string(),
  node_types: z.array(z.string()),
});
export type GenerateRecommendationRow = z.infer<typeof generateRecommendationRowSchema>;

export async function getRecommendationsForUser(
  userId: string,
  ids: readonly string[],
): Promise<GenerateRecommendationRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("recommendations")
    .select("id, analysis_id, title, trigger_kind, node_types")
    .eq("user_id", userId)
    .in("id", [...ids]);
  if (error !== null) failed("recommendations select", error);
  return z.array(generateRecommendationRowSchema).parse(data ?? []);
}

/**
 * Phase 3d (D-94, D-96): the stored signals of one of the user's analyses
 * (one select by id); unparsable items dropped, a missing row → [].
 */
export async function getAnalysisSignalsForUser(userId: string, analysisId: string): Promise<Signal[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("analyses")
    .select("signals")
    .eq("user_id", userId)
    .eq("id", analysisId)
    .maybeSingle();
  if (error !== null) failed("analysis signals select", error);
  if (data === null) return [];
  return parseStoredSignals(z.object({ signals: z.unknown().optional() }).parse(data).signals);
}

export const generateAnalysisRowSchema = z.object({
  id: z.uuid(),
  project_id: z.uuid(),
  commit_sha: z.string().nullable(),
});

export async function getAnalysisRefForUser(userId: string, analysisId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("analyses")
    .select("id, project_id, commit_sha")
    .eq("user_id", userId)
    .eq("id", analysisId)
    .maybeSingle();
  if (error !== null) failed("analysis select", error);
  return data === null ? null : generateAnalysisRowSchema.parse(data);
}

/** True when any of the recommendations has a `generating` or `ready` flow. */
/**
 * Phase 5a (OQ-51 = A): a `generating` or `ready` flow for one of these
 * recommendations ON THIS PLATFORM (index `flows_active_recommendation_key`
 * on (recommendation_id, platform), migration 20261205010000). A flow for
 * another platform never blocks.
 */
export async function hasActiveFlow(
  userId: string,
  recommendationIds: readonly string[],
  platform: LivePlatformId,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("flows")
    .select("id")
    .eq("user_id", userId)
    .in("recommendation_id", [...recommendationIds])
    .eq("platform", platform)
    .in("status", ["generating", "ready"])
    .limit(1);
  if (error !== null) failed("flows select", error);
  return Array.isArray(data) && data.length > 0;
}

/**
 * Inserts one `generating` flow per recommendation (name = its title) in one
 * statement. A racing insert that hits `flows_active_recommendation_key`
 * (per recommendation and platform, OQ-51 = A) inserts nothing (one
 * statement) and becomes the per-platform "already exists" error.
 * No job is created here: the route inserts jobs only after the daily cap
 * passed (D-67), so a refused request never leaves a queued job. Returns
 * flow ids in input order.
 */
export async function insertGeneratingFlows(input: {
  userId: string;
  recommendations: readonly { id: string; title: string }[];
  /** Phase 5a (D-129): the request's platform, never changed after insert. */
  platform: LivePlatformId;
}): Promise<string[]> {
  const supabase = createAdminClient();
  const flowIds = input.recommendations.map(() => crypto.randomUUID());
  const inserted = await supabase.from("flows").insert(
    input.recommendations.map((rec, index) => ({
      id: flowIds[index],
      user_id: input.userId,
      recommendation_id: rec.id,
      name: rec.title.slice(0, 120),
      status: "generating",
      platform: input.platform,
    })),
  );
  if (inserted.error !== null) {
    if (inserted.error.code === UNIQUE_VIOLATION) {
      await deleteFlows(input.userId, flowIds);
      throw new ApiError("VALIDATION_ERROR", flowExistsMessage(input.platform));
    }
    failed("flows insert", inserted.error);
  }
  return flowIds;
}

/**
 * One `generate` job per flow (step `context`, ref_id = flow id), in one
 * statement. A failed insert deletes this request's jobs and flows, then
 * throws.
 */
export async function insertGenerateJobs(userId: string, flowIds: readonly string[]): Promise<void> {
  const supabase = createAdminClient();
  const jobs = await supabase.from("jobs").insert(
    flowIds.map((flowId) => ({
      user_id: userId,
      kind: "generate",
      ref_id: flowId,
      status: "queued",
      step: "context",
    })),
  );
  if (jobs.error !== null) {
    await supabase.from("jobs").delete().eq("kind", "generate").in("ref_id", [...flowIds]);
    await deleteFlows(userId, flowIds);
    failed("jobs insert", jobs.error);
  }
}

/** Removes this request's flows (cap refusal cleanup, D-67; no job exists yet). */
export async function deleteRequestFlows(userId: string, flowIds: readonly string[]): Promise<void> {
  await deleteFlows(userId, flowIds);
}

async function deleteFlows(userId: string, flowIds: readonly string[]): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("flows").delete().eq("user_id", userId).in("id", [...flowIds]);
  if (error !== null) failed("flows delete", error);
}
