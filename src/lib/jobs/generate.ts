import { capFileText } from "@/lib/analysis/prompt";
import { ModelProviderError, type AnalysisModel } from "@/lib/analysis/model/types";
import { CompileError } from "@/lib/compiler";
import { buildGenerationPrompt, GENERATION_MAX_OUTPUT_TOKENS } from "@/lib/generation/prompt";
import { dedupeFeedback, feedbackAt, parseFlowSpecDraft } from "@/lib/generation/parse";
import { extractPayloadFields } from "@/lib/generation/payload-fields";
import { GitHubApiError } from "@/lib/github/errors";
import { AI_MAX_ATTEMPTS, StepAbortedError, decodeText, type AiFailureReason } from "@/lib/jobs/analyze";
import { StepError, accessLost, toStepError } from "@/lib/jobs/errors";
import {
  GENERATE_MAX_MODEL_CALLS,
  GENERATE_MAX_SIGNALS,
  GENERATE_MAX_SNIPPETS,
  GENERATE_SNIPPETS_TOTAL_CHARS,
  type AnalysisContextRef,
  type FeedbackEntry,
  type FlowRef,
  type GenerateState,
  type ProjectRef,
  type RecommendationRef,
  type WorkerDeps,
} from "@/lib/jobs/types";
import { getPlatform, resolvePlatform } from "@/lib/platforms";
import { classifyPath } from "@/lib/security/path-policy";
import { scan } from "@/lib/security/secret-scanner";
import { detectServices, parseStoredSignals } from "@/lib/services/detect";
import type { TestSpec } from "@/schemas/test-run";
import { buildTestRun, buildTestSpec, createDeadline, simulate, type SimulationResult } from "@/lib/simulator";
import { ExportNotSafeError } from "@/lib/validator";
import { signalSchema, type Signal } from "@/schemas/analysis";
import type { JobErrorCode } from "@/schemas/api";
import { jsonValueSchema, setupChecklistSchema } from "@/schemas/flow";

/**
 * Generation job steps (contract section 4, Phase 3b; D-40, D-59):
 * `context` → `ai` → `compile` → `validate` → `simulate` (Phase 4) → `persist`. Each step is
 * idempotent: it reads the parsed `GenerateState`, does one unit of work, and
 * returns the next step with the new state. Repo text is scanned and redacted
 * in the `context` step before anything is written to `jobs.state`. At most 3
 * model calls are started per flow: the counter is written to the job row
 * before each call. Logs carry ids, step names, counts, rule ids and codes
 * only.
 */

export type GenerateOutcome =
  | { kind: "next"; step: string; state: GenerateState }
  /** `persist` finished: the flow is `ready`. */
  | { kind: "done" }
  /** Ends the job without retry; `touchFlow: false` leaves a flow that is no longer `generating` alone. */
  | { kind: "end"; errorCode: JobErrorCode; touchFlow?: boolean };

export interface GenerateStepContext {
  deps: WorkerDeps;
  jobId: string;
  attempts: number;
  flow: FlowRef;
  recommendation: RecommendationRef;
  analysis: AnalysisContextRef;
  project: ProjectRef;
  state: GenerateState;
  signal: AbortSignal;
  /** Deadline of the model call inside the `ai` step (D-36 (d)). */
  aiCallTimeoutMs: number;
}

/** First source files re-read per flow. */
export const GENERATE_SOURCE_FILES = GENERATE_MAX_SNIPPETS;

function assertActive(ctx: GenerateStepContext): void {
  if (ctx.signal.aborted) throw new StepAbortedError();
}

async function github<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toStepError(error);
  }
}

async function installationToken(ctx: GenerateStepContext): Promise<string> {
  const rowId = ctx.project.installation_id;
  if (rowId === null) throw accessLost();
  const githubId = await ctx.deps.db.getInstallationGithubId(rowId, ctx.project.user_id);
  if (githubId === null) throw accessLost();
  return github(() => ctx.deps.github.mintToken(githubId));
}

/**
 * Phase 3d (D-95): detected services over the analysis's FULL signal list
 * (before the source-file filter), credential and provider only.
 */
export function servicesForPrompt(raw: readonly unknown[]): GenerateState["services"] {
  return detectServices(parseStoredSignals(raw)).map((service) => ({
    credential: service.credential,
    provider: service.provider,
  }));
}

/** Signals of the analysis whose file is one of the recommendation's source files (≤ 100). */
export function filterSignals(raw: readonly unknown[], sourceFiles: readonly string[]): Signal[] {
  const wanted = new Set(sourceFiles);
  const out: Signal[] = [];
  for (const item of raw) {
    const parsed = signalSchema.safeParse(item);
    if (!parsed.success || !wanted.has(parsed.data.filePath)) continue;
    out.push(parsed.data);
    if (out.length >= GENERATE_MAX_SIGNALS) break;
  }
  return out;
}

// --- context ------------------------------------------------------------------------

/**
 * `context`: repo identity check (S2-1), tree at the analyzed commit, path
 * policy, blob fetch, scanner and redaction before any state write, caps,
 * filtered signals. A disabled AI ends the flow before any GitHub read.
 */
export async function stepContext(ctx: GenerateStepContext): Promise<GenerateOutcome> {
  const { deps, project, analysis, recommendation } = ctx;
  if (deps.model === null) return { kind: "end", errorCode: "AI_DISABLED" };
  // Phase 5a (P4): the flow's stored platform, before any GitHub read (fail closed, not retried).
  const platform = resolvePlatform(ctx.flow.platform);
  if (platform === null) {
    deps.log?.("flow.platform_unavailable", { jobId: ctx.jobId, flowId: ctx.flow.id });
    return { kind: "end", errorCode: "INTERNAL" };
  }

  const token = await installationToken(ctx);
  const repoId = await github(() => deps.github.getRepoId(token, project.repo_full_name));
  if (project.repo_id === null || repoId === null || repoId !== project.repo_id) throw accessLost();

  const snippets: { path: string; text: string }[] = [];
  const commitSha = analysis.commit_sha;
  if (commitSha !== null) {
    let blobs: { path: string; sha: string; size: number }[] = [];
    try {
      blobs = (await deps.github.getTreeBlobs(token, project.repo_full_name, commitSha)).blobs;
    } catch (error) {
      // A missing tree (the commit is gone) is not an error: continue without snippets.
      if (!(error instanceof GitHubApiError && (error.status === 404 || error.status === 422))) {
        throw toStepError(error);
      }
    }
    const byPath = new Map(blobs.map((blob) => [blob.path, blob]));
    let total = 0;
    for (const path of recommendation.source_files.slice(0, GENERATE_SOURCE_FILES)) {
      const entry = byPath.get(path);
      if (entry === undefined) continue;
      // Path policy first: denied, extension, and size are never fetched.
      if (!classifyPath(entry.path, entry.size).allowed) continue;
      let bytes: Uint8Array;
      try {
        bytes = await deps.github.getBlob(token, project.repo_full_name, entry.sha);
      } catch (error) {
        if (error instanceof GitHubApiError && error.status === 404) continue;
        throw toStepError(error);
      }
      const text = decodeText(bytes);
      if (text === null) continue;
      // The scanner runs before anything else touches the text; its findings are discarded.
      const kept = capFileText(scan(entry.path, text).redacted).text;
      if (total + kept.length > GENERATE_SNIPPETS_TOTAL_CHARS) break;
      snippets.push({ path: entry.path, text: kept });
      total += kept.length;
    }
  }

  assertActive(ctx);
  deps.log?.("generate.context", {
    jobId: ctx.jobId,
    flowId: ctx.flow.id,
    snippets: snippets.length,
  });
  return {
    kind: "next",
    step: "ai",
    state: {
      snippets,
      signals: filterSignals(analysis.signals, recommendation.source_files),
      services: servicesForPrompt(analysis.signals),
      modelCalls: 0,
      lastProviderFailure: false,
      feedback: [],
      // G1 (P1): field names only, from the redacted snippets.
      payloadFields: extractPayloadFields(snippets),
      finalDraft: false,
      platform: platform.id,
    },
  };
}

// --- ai -----------------------------------------------------------------------------

/** Back to `ai` with feedback; drafts, compile output and the TestSpec are dropped (`bestValid` is kept). */
function backToAi(state: GenerateState, feedback: readonly FeedbackEntry[]): GenerateOutcome {
  const next: GenerateState = {
    snippets: state.snippets,
    signals: state.signals,
    services: state.services,
    modelCalls: state.modelCalls,
    lastProviderFailure: false,
    feedback: dedupeFeedback(feedback),
    payloadFields: state.payloadFields,
    finalDraft: false,
    platform: state.platform,
    ...(state.bestValid === undefined ? {} : { bestValid: state.bestValid }),
  };
  return { kind: "next", step: "ai", state: next };
}

/**
 * G3 (D-103): instead of ending the flow `failed`, continue with the most
 * recent draft that passed the validator; no model call, never back to `ai`.
 * null when there is no such draft.
 */
function fallbackToBestValid(ctx: GenerateStepContext, state: GenerateState, code: JobErrorCode): GenerateOutcome | null {
  if (state.bestValid === undefined) return null;
  ctx.deps.log?.("generate.fallback", { jobId: ctx.jobId, flowId: ctx.flow.id, code, modelCalls: state.modelCalls });
  return {
    kind: "next",
    step: "compile",
    state: {
      snippets: state.snippets,
      signals: state.signals,
      services: state.services,
      modelCalls: state.modelCalls,
      lastProviderFailure: state.lastProviderFailure,
      feedback: [],
      payloadFields: state.payloadFields,
      bestValid: state.bestValid,
      finalDraft: true,
      platform: state.platform,
      spec: state.bestValid,
    },
  };
}

/** Ends the flow with `code`, unless G3 continues with `bestValid`. */
function endOrFallback(ctx: GenerateStepContext, state: GenerateState, code: JobErrorCode): GenerateOutcome {
  return fallbackToBestValid(ctx, state, code) ?? { kind: "end", errorCode: code };
}

/** `ai`: at most 3 started calls per flow; the counter is written before each call. */
export async function stepGenerateAi(ctx: GenerateStepContext): Promise<GenerateOutcome> {
  const { deps, state } = ctx;
  if (deps.model === null) return endOrFallback(ctx, state, "AI_DISABLED");
  if (state.modelCalls >= GENERATE_MAX_MODEL_CALLS) {
    return endOrFallback(ctx, state, state.lastProviderFailure ? "AI_UNAVAILABLE" : "GENERATION_EXHAUSTED");
  }
  // Count the call before it starts (one updateJob, lock held), so a timeout
  // or a crash still counts. Until a response arrives the call counts as a
  // provider failure.
  const counted: GenerateState = { ...state, modelCalls: state.modelCalls + 1, lastProviderFailure: true };
  assertActive(ctx);
  const held = await deps.db.updateJob(ctx.jobId, deps.workerId, { state: counted });
  if (!held) throw new StepAbortedError();

  const call = new AbortController();
  const abortCall = () => call.abort();
  const deadline = setTimeout(abortCall, ctx.aiCallTimeoutMs);
  if (ctx.signal.aborted) call.abort();
  ctx.signal.addEventListener("abort", abortCall, { once: true });
  try {
    return await runGenerationCall({ ...ctx, state: counted }, deps.model, call.signal);
  } finally {
    clearTimeout(deadline);
    ctx.signal.removeEventListener("abort", abortCall);
  }
}

async function runGenerationCall(
  ctx: GenerateStepContext,
  model: AnalysisModel,
  callSignal: AbortSignal,
): Promise<GenerateOutcome> {
  const { deps, state, recommendation } = ctx;
  const platform = getPlatform(state.platform);
  const built = buildGenerationPrompt({
    recommendation,
    signals: state.signals,
    services: state.services,
    snippets: state.snippets,
    feedback: state.feedback,
    platform,
  });
  const startedAt = Date.now();
  // D-35 (b): one `ai.failed` line per failed call or unusable output, five keys only.
  const logFailure = (reason: AiFailureReason, status: number | null) =>
    deps.log?.("ai.failed", {
      jobId: ctx.jobId,
      attempt: ctx.attempts,
      reason,
      status,
      elapsedMs: Date.now() - startedAt,
    });

  let output;
  try {
    output = await model.analyze({
      system: built.system,
      prompt: built.prompt,
      maxOutputTokens: GENERATION_MAX_OUTPUT_TOKENS,
      signal: callSignal,
    });
  } catch (error) {
    // D-36 (d): a step-budget abort is INTERNAL and writes no line.
    if (ctx.signal.aborted) throw new StepAbortedError();
    if (error instanceof ModelProviderError) {
      logFailure(error.reason, error.status);
      const retryable = error.retryable && ctx.attempts < AI_MAX_ATTEMPTS;
      // G3: a failure that would end the flow continues with `bestValid` when there is one.
      const fallback = retryable ? null : fallbackToBestValid(ctx, state, "AI_UNAVAILABLE");
      if (fallback !== null) return fallback;
      throw new StepError("AI_UNAVAILABLE", retryable, "model call failed");
    }
    logFailure("internal", null);
    throw new StepError("INTERNAL", ctx.attempts < AI_MAX_ATTEMPTS, "model call failed");
  }
  // R2c-5: every billed response is logged before any abort check.
  await deps.db.insertUsageEvent({
    userId: ctx.flow.user_id,
    kind: "generation",
    tokensIn: output.tokensIn,
    tokensOut: output.tokensOut,
    refId: ctx.flow.id,
  });
  assertActive(ctx);

  const parsed = parseFlowSpecDraft(output.text, recommendation.source_files, platform);
  if (!parsed.ok) {
    logFailure(parsed.reason, null);
    deps.log?.("generate.feedback", {
      jobId: ctx.jobId,
      flowId: ctx.flow.id,
      modelCalls: state.modelCalls,
      rules: parsed.feedback.map((entry) => entry.rule).join(","),
    });
    return backToAi(state, parsed.feedback);
  }
  return {
    kind: "next",
    step: "compile",
    state: {
      snippets: state.snippets,
      signals: state.signals,
      services: state.services,
      modelCalls: state.modelCalls,
      lastProviderFailure: false,
      feedback: [],
      payloadFields: state.payloadFields,
      finalDraft: false,
      platform: state.platform,
      ...(state.bestValid === undefined ? {} : { bestValid: state.bestValid }),
      spec: parsed.spec,
    },
  };
}

// --- compile, validate, persist -----------------------------------------------------

/** `compile`: the platform's file (n8n JSON) and setup checklist from `state.spec` (pure). */
export async function stepCompile(ctx: GenerateStepContext): Promise<GenerateOutcome> {
  const { state } = ctx;
  if (state.spec === undefined) return backToAi(state, []);
  let compiled;
  try {
    compiled = getPlatform(state.platform).compile(state.spec);
  } catch (error) {
    // A checked spec always compiles; anything else is our bug, not the model's.
    if (error instanceof CompileError) throw new StepError("INTERNAL", false, `compile ${error.reason}`);
    throw error;
  }
  assertActive(ctx);
  return {
    kind: "next",
    step: "validate",
    state: { ...state, n8nJson: jsonValueSchema.parse(compiled.file), checklist: compiled.checklist },
  };
}

/**
 * `validate`: `validateWorkflow(n8nJson, checklist)`, then `assertExportSafe`
 * (D-50). A failure becomes feedback and sends the job back to `ai` under the
 * same 3-call cap.
 */
export async function stepValidate(ctx: GenerateStepContext): Promise<GenerateOutcome> {
  const { deps, state } = ctx;
  if (state.spec === undefined || state.n8nJson === undefined || state.checklist === undefined) {
    return backToAi(state, []);
  }
  const nodes = state.spec.nodes;
  const indexByLabel = new Map(nodes.map((node, index) => [node.label, index]));
  const feedback: FeedbackEntry[] = [];
  const platform = getPlatform(state.platform);
  const result = platform.validate(state.n8nJson, state.checklist);
  if (!result.ok) {
    for (const error of result.errors) {
      // S3b-3: feedback names the node by position, never by its model-chosen key.
      const index = error.nodeName === undefined ? undefined : indexByLabel.get(error.nodeName);
      feedback.push(feedbackAt(`V${error.rule}`, index));
    }
  } else {
    try {
      platform.assertExportSafe(state.n8nJson);
    } catch (error) {
      if (!(error instanceof ExportNotSafeError)) throw error;
      feedback.push({ rule: `EXPORT_${error.rule.toUpperCase() as Uppercase<typeof error.rule>}` });
    }
  }
  if (feedback.length === 0) {
    assertActive(ctx);
    // G4: this draft passed the validator; it is the fallback from now on.
    return { kind: "next", step: "simulate", state: { ...state, bestValid: state.spec } };
  }
  // `bestValid` passed this validator before; failing now is our bug, not the model's.
  if (state.finalDraft) return { kind: "end", errorCode: "INTERNAL" };
  const entries = dedupeFeedback(feedback);
  deps.log?.("flow.validation_failed", {
    jobId: ctx.jobId,
    flowId: ctx.flow.id,
    rules: entries.map((entry) => entry.rule).join(","),
    nodeKeys: entries
      .map((entry) => (entry.node === undefined ? undefined : nodes[entry.node - 1]?.key))
      .filter((key): key is string => key !== undefined)
      .join(","),
  });
  return backToAi(state, entries);
}

// --- simulate (Phase 4, G4) -------------------------------------------------------

/** Rules of a simulation that go back to the model (D-104): errors S1 and S3 only. */
const SIMULATION_FEEDBACK_RULES: ReadonlySet<string> = new Set(["S1", "S3"]);

/** S1 / S3 errors of a run as feedback: rule plus the node's 1-based position in the draft (D-64). */
export function simulationFeedback(result: SimulationResult, nodeKeys: readonly string[]): FeedbackEntry[] {
  const feedback: FeedbackEntry[] = [];
  for (const record of result.cases) {
    for (const [key, step] of record.steps) {
      for (const problem of step.problems) {
        if (!SIMULATION_FEEDBACK_RULES.has(problem.rule)) continue;
        const index = nodeKeys.indexOf(key);
        feedback.push(feedbackAt(problem.rule as "S1" | "S3", index < 0 ? undefined : index));
      }
    }
  }
  return dedupeFeedback(feedback);
}

/**
 * `simulate`: builds the TestSpec from the checked spec and the payload field
 * names, runs the simulator, and stores the TestSpec. Errors S1 / S3 go back
 * to `ai` while calls remain and this is not the final draft; everything
 * else (uncovered branches, S2 warnings, run errors) advances to `persist`.
 */
export async function stepSimulate(ctx: GenerateStepContext): Promise<GenerateOutcome> {
  const { deps, state } = ctx;
  if (state.spec === undefined || state.n8nJson === undefined || state.checklist === undefined) {
    return backToAi(state, []);
  }
  // S4-1: one 5 s budget for building the TestSpec and running it.
  const deadline = createDeadline(() => deps.now().getTime());
  const testSpec = buildTestSpec(state.spec, state.payloadFields, { deadline });
  const result = simulate(state.spec, testSpec, { deadline });
  assertActive(ctx);
  const next: GenerateState = { ...state, testSpec };
  const feedback = simulationFeedback(result, state.spec.nodes.map((node) => node.key));
  if (feedback.length > 0 && !state.finalDraft && state.modelCalls < GENERATE_MAX_MODEL_CALLS) {
    deps.log?.("flow.simulation_failed", {
      jobId: ctx.jobId,
      flowId: ctx.flow.id,
      rules: feedback.map((entry) => entry.rule).join(","),
      nodes: feedback.map((entry) => entry.node ?? "").filter((node) => node !== "").join(","),
    });
    return backToAi(next, feedback);
  }
  return { kind: "next", step: "persist", state: next };
}

// --- persist ------------------------------------------------------------------------

/** JSON text with object keys sorted, for order-insensitive deep equality of JSON values. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

/**
 * S3b-1: `state` made a round trip through `jobs.state` since `validate`, so
 * `persist` recompiles `state.spec`, requires the result to equal the stored
 * `n8nJson` and `checklist` (the canvas is drawn from `flow_spec`, the
 * download is `n8n_json`: they must match), and runs `validateWorkflow` and
 * `assertExportSafe` once more. True only when everything holds.
 */
function persistedOutputHolds(state: GenerateState & Required<Pick<GenerateState, "spec" | "n8nJson" | "checklist">>): boolean {
  const platform = getPlatform(state.platform);
  let compiled;
  try {
    compiled = platform.compile(state.spec);
  } catch (error) {
    if (error instanceof CompileError) return false;
    throw error;
  }
  const workflow = jsonValueSchema.safeParse(compiled.file);
  const checklist = setupChecklistSchema.safeParse(compiled.checklist);
  if (!workflow.success || !checklist.success) return false;
  if (canonicalJson(workflow.data) !== canonicalJson(state.n8nJson)) return false;
  if (canonicalJson(checklist.data) !== canonicalJson(state.checklist)) return false;
  if (!platform.validate(workflow.data, checklist.data).ok) return false;
  try {
    platform.assertExportSafe(workflow.data);
  } catch (error) {
    if (error instanceof ExportNotSafeError) return false;
    throw error;
  }
  return true;
}

/**
 * `persist`: the flow becomes `ready` (only while still `generating`); state
 * is cleared by the worker. Before writing, the stored output is re-checked
 * (S3b-1). A mismatch or a failed re-check ends the job `INTERNAL` (flow
 * `failed`, nothing written) rather than going back to `ai`: the checked
 * spec already passed `validate`, so a difference here is a corrupted or
 * tampered `jobs.state` or our own bug, not something the model can fix (the
 * same reasoning as a `CompileError` in `compile`), and it must not use up
 * the user's model calls.
 */
export async function stepPersist(ctx: GenerateStepContext): Promise<GenerateOutcome> {
  const { deps, state } = ctx;
  const { spec, n8nJson, checklist } = state;
  if (spec === undefined || n8nJson === undefined || checklist === undefined) {
    return backToAi(state, []);
  }
  // A job that reached `persist` before Phase 4 has no TestSpec yet: simulate first.
  if (state.testSpec === undefined) return { kind: "next", step: "simulate", state };
  // Phase 5a (P4): the state's platform must be the flow row's, read back for this step.
  if (state.platform !== ctx.flow.platform || !persistedOutputHolds({ ...state, spec, n8nJson, checklist })) {
    deps.log?.("flow.persist_mismatch", { jobId: ctx.jobId, flowId: ctx.flow.id });
    return { kind: "end", errorCode: "INTERNAL" };
  }
  // G5: the TestSpec is rebuilt and must equal the stored one; the run is re-done here,
  // within one 5 s budget (S4-1). A rebuild cut short by the budget holds the first
  // cases of the full build only, so it must be a prefix of the stored one; it is
  // then the TestSpec used and stored.
  const deadline = createDeadline(() => deps.now().getTime());
  const testSpec = buildTestSpec(spec, state.payloadFields, { deadline });
  const matches = deadline.expired()
    ? isPrefixTestSpec(testSpec, state.testSpec)
    : canonicalJson(testSpec) === canonicalJson(state.testSpec);
  if (!matches) {
    deps.log?.("flow.persist_mismatch", { jobId: ctx.jobId, flowId: ctx.flow.id });
    return { kind: "end", errorCode: "INTERNAL" };
  }
  const result = simulate(spec, testSpec, { deadline });
  const { versions } = getPlatform(state.platform);
  const built = buildTestRun({ spec, testSpec, result, checklist, source: "generation" });
  if (built.redacted > 0) deps.log?.("flow.test_redacted", { flowId: ctx.flow.id, count: built.redacted });
  if (built.droppedCases > 0) deps.log?.("flow.test_capped", { flowId: ctx.flow.id, count: built.droppedCases });
  const { level, passed, source, simulatorVersion, ...results } = built.run;
  assertActive(ctx);
  const updated = await deps.db.updateGeneratingFlow(ctx.flow.id, {
    name: spec.name,
    flow_spec: spec,
    n8n_json: n8nJson,
    setup_checklist: checklist,
    catalog_version: versions.catalogVersion,
    n8n_version: versions.platformVersion,
    test_spec: jsonValueSchema.parse(testSpec),
    status: "ready",
    error_code: null,
  });
  if (!updated) return { kind: "end", errorCode: "INTERNAL", touchFlow: false };
  // R4-7: the run row is written only once the flow is ready, so a flow that is not
  // ready never keeps a generation run. A failed insert leaves a ready flow without
  // a run (the user can run the test); it is logged by id and never retried, because
  // the flow write already happened.
  const runRow = {
    flowId: ctx.flow.id,
    userId: ctx.flow.user_id,
    level,
    passed,
    source,
    simulatorVersion,
    results: jsonValueSchema.parse(results),
  };
  try {
    await deps.db.insertTestRun(runRow);
  } catch {
    deps.log?.("flow.test_run_insert_failed", { jobId: ctx.jobId, flowId: ctx.flow.id });
  }
  return { kind: "done" };
}

/** True when `rebuilt` (cut short by the time budget) holds exactly the first cases of `stored`. */
function isPrefixTestSpec(rebuilt: TestSpec, stored: TestSpec): boolean {
  if (rebuilt.cases.length > stored.cases.length) return false;
  return (
    canonicalJson({ ...rebuilt, cases: [] }) === canonicalJson({ ...stored, cases: [] }) &&
    canonicalJson(rebuilt.cases) === canonicalJson(stored.cases.slice(0, rebuilt.cases.length))
  );
}

export async function runGenerateStep(ctx: GenerateStepContext, step: string): Promise<GenerateOutcome> {
  if (step === "context") return stepContext(ctx);
  if (step === "ai") return stepGenerateAi(ctx);
  if (step === "compile") return stepCompile(ctx);
  if (step === "validate") return stepValidate(ctx);
  if (step === "simulate") return stepSimulate(ctx);
  if (step === "persist") return stepPersist(ctx);
  throw new StepError("INTERNAL", false, "unknown step");
}
