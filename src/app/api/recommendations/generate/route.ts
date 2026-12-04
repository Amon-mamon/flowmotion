import { z } from "zod";

import { audit } from "@/server/audit";
import { setProjectRepoId } from "@/server/analyses";
import { requireSameOrigin, requireUser } from "@/server/auth";
import { consumeDailyCapAllOrNothing } from "@/server/daily-cap";
import {
  ONE_ANALYSIS_MESSAGE,
  RECONNECT_TO_GENERATE,
  deleteRequestFlows,
  insertGenerateJobs,
  insertGeneratingFlows,
  getAnalysisRefForUser,
  getRecommendationsForUser,
  flowExistsMessage,
  hasActiveFlow,
} from "@/server/flows/data";
import { refreshRequired, requireRepoAccess } from "@/server/github/repo-access";
import { ApiError, ok, parseJsonBody, withApi, zodMessage } from "@/server/http";
import { logServerError } from "@/server/log";
import { expireStaleJobs, scheduleWorkerTrigger } from "@/server/jobs/trigger";
import { getProjectForUser } from "@/server/projects";
import { RATE_LIMITS, enforceUserLimit } from "@/server/rate-limit";
import { platformSupportOf, resolvePlatform } from "@/lib/platforms";
import { generateBodySchema, type GenerateBody } from "@/schemas/flow";
import { PLATFORM_LABELS, isLivePlatform } from "@/schemas/platform";

const CHOOSE_PLATFORM_MESSAGE = "Choose a platform.";

/**
 * Body Zod (section 6, D-129): a missing or unknown `platform` →
 * "Choose a platform."; any other body failure keeps today's message.
 */
function parseGenerateBody(raw: unknown): GenerateBody {
  const result = generateBodySchema.safeParse(raw);
  if (result.success) return result.data;
  if (result.error.issues.some((issue) => issue.path[0] === "platform")) {
    throw new ApiError("VALIDATION_ERROR", CHOOSE_PLATFORM_MESSAGE);
  }
  throw new ApiError("VALIDATION_ERROR", zodMessage(result.error));
}

/**
 * POST /api/recommendations/generate `GenerateBody` → `{ flowIds }` 202
 * (Phase 3b). All-or-nothing. Check order (contract section 6): session →
 * Origin → 10/min (route `generate`) → body (Phase 5a: platform missing or
 * unknown → "Choose a platform.") → platform live (nothing read before) →
 * every recommendation is the user's (NOT_FOUND) and from one analysis →
 * every recommendation supported on the platform (D-128, first unsupported
 * in request order) → installation present →
 * repository access + S2-1 name match (GITHUB_REFRESH_REQUIRED) → no
 * generating/ready flow for this recommendation on this platform (OQ-51 = A) → stale analysis unless allowStale → insert flows →
 * daily cap (counted per recommendation) → insert jobs → trigger the worker →
 * audit `flow.generate` per flow.
 *
 * D-67 (S3b-5, R3b-1): a failed request never consumes cap units, and the
 * cap is enforced before any job is queued (contract section 6). A lost
 * insert race or a failed flow insert never reaches the cap. A cap refusal
 * (or cap error) deletes this request's flows and gives back its units; if
 * that cleanup fails it is logged, the cap error is still returned, and the
 * units are kept (no queued job exists either way). A failed job insert
 * removes the rows and gives back every unit. The 30/day cap is never
 * exceeded.
 */
export const POST = withApi("recommendations.generate", async (request) => {
  const user = await requireUser();
  requireSameOrigin(request);
  await enforceUserLimit("generate", user.id, RATE_LIMITS.heavy);
  const body = parseGenerateBody(await parseJsonBody(request, z.unknown()));
  if (!isLivePlatform(body.platform)) {
    throw new ApiError(
      "VALIDATION_ERROR",
      `${PLATFORM_LABELS[body.platform]} is coming soon. Choose an available platform.`,
    );
  }
  const platform = resolvePlatform(body.platform);
  if (platform === null) throw new ApiError("INTERNAL");
  const ids = body.recommendationIds;

  const recs = await getRecommendationsForUser(user.id, ids);
  if (recs.length !== ids.length) throw new ApiError("NOT_FOUND");
  const analysisIds = new Set(recs.map((rec) => rec.analysis_id));
  if (analysisIds.size !== 1) throw new ApiError("VALIDATION_ERROR", ONE_ANALYSIS_MESSAGE);
  const [analysisId] = [...analysisIds];
  if (analysisId === undefined) throw new ApiError("NOT_FOUND");

  // Phase 5a (D-128, P5): every recommendation must be buildable on the platform; first unsupported in request order.
  const recsById = new Map(recs.map((rec) => [rec.id, rec]));
  for (const id of ids) {
    const rec = recsById.get(id);
    if (rec === undefined) throw new ApiError("NOT_FOUND");
    const support = platformSupportOf(platform, { triggerKind: rec.trigger_kind, nodeTypes: rec.node_types });
    if (!support.supported) {
      throw new ApiError("VALIDATION_ERROR", `Can't build this on ${platform.label}. ${support.reason}.`);
    }
  }

  const analysis = await getAnalysisRefForUser(user.id, analysisId);
  if (analysis === null) throw new ApiError("NOT_FOUND");
  const project = await getProjectForUser(user.id, analysis.project_id);
  if (project === null) throw new ApiError("NOT_FOUND");
  if (project.installation_id === null) throw new ApiError("VALIDATION_ERROR", RECONNECT_TO_GENERATE);

  // Generation re-reads repository files, so it needs the same access as analyze.
  const access = await requireRepoAccess(user.id, project.installation_id, {
    repoId: project.repo_id,
    fullName: project.repo_full_name,
  });
  if (access.repo_full_name.toLowerCase() !== project.repo_full_name.toLowerCase()) throw refreshRequired();
  if (project.repo_id === null) await setProjectRepoId(user.id, project.id, access.repo_id);

  // D-29 (OQ-34): an expired generating flow must not block a new attempt.
  await expireStaleJobs();
  // OQ-51 = A: one active flow per recommendation per platform.
  if (await hasActiveFlow(user.id, ids, platform.id)) {
    throw new ApiError("VALIDATION_ERROR", flowExistsMessage(platform.id));
  }

  if (analysis.commit_sha !== project.last_commit_sha && body.allowStale !== true) {
    throw new ApiError("PROJECT_STALE_ANALYSIS");
  }

  const flowIds = await insertGeneratingFlows({
    userId: user.id,
    recommendations: ids.map((id) => {
      const rec = recsById.get(id);
      if (rec === undefined) throw new ApiError("NOT_FOUND");
      return { id: rec.id, title: rec.title };
    }),
    // Phase 5a (D-129): flows.platform = the request's platform, never changed after insert.
    platform: platform.id,
  });
  const grant = await consumeDailyCapAllOrNothing(user.id, "generate", ids.length, {
    onRefused: async () => {
      try {
        await deleteRequestFlows(user.id, flowIds);
        return true;
      } catch (error) {
        logServerError("recommendations.generate.cleanup", error);
        return false;
      }
    },
  });
  try {
    await insertGenerateJobs(user.id, flowIds);
  } catch (error) {
    await grant.refund();
    throw error;
  }
  scheduleWorkerTrigger({ userId: user.id });
  for (const flowId of flowIds) await audit(user.id, "flow.generate", flowId);
  return ok({ flowIds }, 202);
});
