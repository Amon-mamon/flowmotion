import { z } from "zod";

import { isoDateTimeSchema, jobErrorCodeSchema, uuidSchema } from "@/schemas/api";
import { platformIdSchema } from "@/schemas/platform";
import { automationCategorySchema, automationSizeSchema } from "@/schemas/recommendation";
import { serviceReadinessSchema, setupGuideSchema } from "@/schemas/services";

/**
 * Flow DTOs (docs/contract.md section 6, Phase 3a). Runtime-neutral: shared by
 * route handlers, the worker and the frontend. camelCase throughout.
 */

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/** Deepest nesting a JSON value may have before it is refused. */
export const JSON_MAX_DEPTH = 32;

/**
 * True when `value` is plain JSON (finite numbers, plain objects, arrays) no
 * deeper than `maxDepth`. Iterative, so hostile nesting cannot overflow the
 * stack.
 */
export function isJsonValue(value: unknown, maxDepth: number = JSON_MAX_DEPTH): value is JsonValue {
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    const item = current.value;
    if (item === null || typeof item === "string" || typeof item === "boolean") continue;
    if (typeof item === "number") {
      if (!Number.isFinite(item)) return false;
      continue;
    }
    if (typeof item !== "object") return false;
    if (current.depth >= maxDepth) return false;
    if (Array.isArray(item)) {
      for (const child of item) stack.push({ value: child, depth: current.depth + 1 });
      continue;
    }
    const proto: unknown = Object.getPrototypeOf(item);
    if (proto !== Object.prototype && proto !== null) return false;
    for (const child of Object.values(item)) stack.push({ value: child, depth: current.depth + 1 });
  }
  return true;
}

export const jsonValueSchema = z.custom<JsonValue>((value) => isJsonValue(value), {
  message: "Not a JSON value",
});

export const FLOW_STATUSES = ["generating", "ready", "failed"] as const;
export const flowStatusSchema = z.enum(FLOW_STATUSES);
export type FlowStatus = z.infer<typeof flowStatusSchema>;

const checklistEntrySchema = z.object({
  /** Catalog credential name ("Slack") or placeholder token ("YOUR_SLACK_CHANNEL"). */
  name: z.string(),
  /** Node labels. */
  usedBy: z.array(z.string()),
});

/** Built by the compiler, never by the model (section 8). */
export const setupChecklistSchema = z.object({
  credentials: z.array(checklistEntrySchema),
  placeholders: z.array(checklistEntrySchema),
  /** Fixed sentences chosen by code. */
  warnings: z.array(z.string()),
});
export type SetupChecklist = z.infer<typeof setupChecklistSchema>;

export const flowNodeViewSchema = z.object({
  key: z.string(),
  label: z.string(),
  /** Full n8n type, for example "n8n-nodes-base.slack". */
  nodeType: z.string(),
  tier: z.union([z.literal(1), z.literal(2)]),
  isTrigger: z.boolean(),
  /** FlowSpec params, read-only. */
  params: z.record(z.string(), jsonValueSchema),
  credential: z.string().nullable(),
  sourceFiles: z.array(z.string()),
  notes: z.string().nullable(),
  position: z.object({ x: z.number(), y: z.number() }),
  /** Capped at 16 (S4b-1): the canvas draws one handle per input/output. */
  inputs: z.number().int().nonnegative().max(16),
  outputs: z.number().int().nonnegative().max(16),
  /** length = outputs; "" when unnamed. */
  outputLabels: z.array(z.string()).max(16),
});
export type FlowNodeView = z.infer<typeof flowNodeViewSchema>;

export const flowEdgeViewSchema = z.object({
  /** "<from>:<output>-><to>:<input>" */
  id: z.string(),
  from: z.string(),
  to: z.string(),
  output: z.number().int().nonnegative(),
  input: z.number().int().nonnegative(),
});
export type FlowEdgeView = z.infer<typeof flowEdgeViewSchema>;

// --- Phase 4 (D-102..D-110): test run summary. The full TestRun DTO lives in
// src/schemas/test-run.ts, which re-exports these and builds on them (kept
// here so flow.ts never imports test-run.ts: no import cycle). ---

export const TEST_LEVELS = ["valid", "simulated"] as const;
export const testLevelSchema = z.enum(TEST_LEVELS);
export type TestLevel = z.infer<typeof testLevelSchema>;

/** A run that ended early: a simulator limit or an unexpected exception (never model feedback). */
export const TEST_RUN_ERRORS = ["limit", "internal"] as const;
export const testRunErrorSchema = z.enum(TEST_RUN_ERRORS);
export type TestRunError = z.infer<typeof testRunErrorSchema>;

export const TEST_RUN_SOURCES = ["generation", "user"] as const;
export const testRunSourceSchema = z.enum(TEST_RUN_SOURCES);
export type TestRunSource = z.infer<typeof testRunSourceSchema>;

/** At most 12 test cases per run (docs/testing.md). */
export const MAX_TEST_CASES = 12;
/** At most 280 branches per run (docs/contract.md section 6). */
export const MAX_TEST_BRANCHES = 280;
/** 12 cases x 40 steps: upper bound for the step counters. */
const MAX_TEST_STEPS_TOTAL = MAX_TEST_CASES * 40;

/** Fields of TestRunSummary; `testRunSchema` extends this shape. */
export const testRunSummaryShape = {
  id: uuidSchema,
  level: testLevelSchema,
  passed: z.boolean(),
  createdAt: isoDateTimeSchema,
  source: testRunSourceSchema,
  error: testRunErrorSchema.nullable(),
  /** 1..12; 0 only when `error` is set before any case ran. */
  caseCount: z.number().int().min(0).max(MAX_TEST_CASES),
  failedCaseCount: z.number().int().min(0).max(MAX_TEST_CASES),
  coverage: z.strictObject({
    covered: z.number().int().min(0).max(MAX_TEST_BRANCHES),
    /** 0 = no branch node. */
    total: z.number().int().min(0).max(MAX_TEST_BRANCHES),
  }),
  /** Steps with an error, all cases. */
  problemCount: z.number().int().min(0).max(MAX_TEST_STEPS_TOTAL),
  /** Steps with a warning, all cases. */
  warningCount: z.number().int().min(0).max(MAX_TEST_STEPS_TOTAL),
};

type TestRunSummaryFields = {
  level: TestLevel;
  passed: boolean;
  error: TestRunError | null;
  caseCount: number;
  failedCaseCount: number;
  coverage: { covered: number; total: number };
};

/**
 * The verdict rules from docs/testing.md "Checks", shared by the summary and
 * the full run: the run passes only with no failed case and no run error;
 * `simulated` exactly when it passes with every branch covered.
 */
export function checkTestRunSummary(value: TestRunSummaryFields, ctx: z.RefinementCtx): void {
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  if (value.failedCaseCount > value.caseCount) issue("failedCaseCount exceeds caseCount");
  if (value.coverage.covered > value.coverage.total) issue("covered exceeds total");
  if (value.caseCount === 0 && value.error === null) issue("caseCount 0 requires a run error");
  const passes = value.error === null && value.caseCount > 0 && value.failedCaseCount === 0;
  if (value.passed !== passes) issue("passed does not match the cases and the run error");
  const simulated = passes && value.coverage.covered === value.coverage.total;
  if ((value.level === "simulated") !== simulated) issue("level does not match the verdict and coverage");
}

/** Phase 4: summary of the newest run (`FlowDetail.latestTestRun`); null when the flow has none. */
export const testRunSummarySchema = z.strictObject(testRunSummaryShape).superRefine(checkTestRunSummary);
export type TestRunSummary = z.infer<typeof testRunSummarySchema>;

// --- Phase 3c (D-73, D-75): size and plain-language explanation, built by code ---

/** Computed by `flowSize(spec)` (section 7 "Flow size"). */
export const flowSizeInfoSchema = z.object({
  level: automationSizeSchema,
  /** Node count including the trigger. */
  steps: z.number().int().min(1).max(40),
  services: z.number().int().min(0).max(40),
  branchPoints: z.number().int().min(0).max(40),
});
export type FlowSizeInfo = z.infer<typeof flowSizeInfoSchema>;

export const flowStepExplanationSchema = z.object({
  /** 1-based, canvas order. */
  position: z.number().int().min(1).max(39),
  nodeKey: z.string(),
  /** Node label. */
  title: z.string(),
  /** One plain sentence. */
  text: z.string().max(1000),
});
export type FlowStepExplanation = z.infer<typeof flowStepExplanationSchema>;

export const flowNeedSchema = z.object({
  kind: z.enum(["credential", "placeholder"]),
  /** Credential name or YOUR_… token. */
  label: z.string(),
  detail: z.string().max(1000),
});
export type FlowNeed = z.infer<typeof flowNeedSchema>;

const effectListSchema = z.array(z.string().max(200)).max(40);

/** Built by `explainFlow(spec, checklist)` at read time, never by the model. */
export const flowExplanationSchema = z.object({
  summary: z.string().max(1000),
  trigger: z.object({ nodeKey: z.string(), title: z.string(), text: z.string().max(1000) }),
  /** Every non-trigger node once. */
  steps: z.array(flowStepExplanationSchema).max(39),
  effects: z.object({
    /** Phase 3c review fixes (D-77). */
    readsData: effectListSchema,
    sendsMessages: effectListSchema,
    writesData: effectListSchema,
    callsExternal: effectListSchema,
    /** Phase 3c review fixes (D-77). */
    repliesToCaller: effectListSchema,
    /** True exactly when the trigger node's type is webhook (D-77). */
    publicTrigger: z.boolean(),
  }),
  /** Credentials first, then placeholders, both in checklist order. */
  needs: z.array(flowNeedSchema).max(80),
});
export type FlowExplanation = z.infer<typeof flowExplanationSchema>;

/** GET /api/flows/:id */
export const flowDetailSchema = z.object({
  id: uuidSchema,
  recommendationId: uuidSchema,
  analysisId: uuidSchema,
  projectId: uuidSchema,
  repoFullName: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: flowStatusSchema,
  errorCode: jobErrorCodeSchema.nullable(),
  n8nVersion: z.string().nullable(),
  catalogVersion: z.string().nullable(),
  importVerified: z.boolean(),
  /** [] unless ready. */
  nodes: z.array(flowNodeViewSchema),
  edges: z.array(flowEdgeViewSchema),
  /** null unless ready. */
  checklist: setupChecklistSchema.nullable(),
  latestTestRun: testRunSummarySchema.nullable(),
  createdAt: isoDateTimeSchema,
  /** Phase 3c: the recommendation's category. */
  category: automationCategorySchema,
  /** Phase 3c: null unless ready. */
  size: flowSizeInfoSchema.nullable(),
  /** Phase 3c: null exactly when checklist is null. */
  explanation: flowExplanationSchema.nullable(),
  /** Phase 3d (D-94): null when checklist is null, or (logged) when building fails. */
  readiness: serviceReadinessSchema.nullable(),
  /** Phase 3d (D-96): null when checklist is null, or (logged) when building fails. */
  setupGuide: setupGuideSchema.nullable(),
  /** Phase 5a (D-129): the flow's platform, chosen at Generate (flows.platform). */
  platform: platformIdSchema,
});
export type FlowDetail = z.infer<typeof flowDetailSchema>;

export const flowSummarySchema = z.object({
  id: uuidSchema,
  recommendationId: uuidSchema,
  analysisId: uuidSchema,
  projectId: uuidSchema,
  repoFullName: z.string(),
  name: z.string(),
  status: flowStatusSchema,
  errorCode: jobErrorCodeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  /** Phase 3c: from the recommendation. */
  category: automationCategorySchema,
  /** Phase 3c: null unless ready. */
  size: automationSizeSchema.nullable(),
  /** Phase 4: newest run's level; null when no run or not ready. */
  testLevel: testLevelSchema.nullable(),
  /** Phase 4: newest run's passed; null when no run. */
  testPassed: z.boolean().nullable(),
  /** Phase 5a (D-129): flows.platform. */
  platform: platformIdSchema,
});
export type FlowSummary = z.infer<typeof flowSummarySchema>;

/** GET /api/flows */
export const flowsResponseSchema = z.object({ flows: z.array(flowSummarySchema) });
export type FlowsResponse = z.infer<typeof flowsResponseSchema>;

/** POST /api/recommendations/generate body: 1..8 unique uuids. */
export const generateBodySchema = z.object({
  recommendationIds: z
    .array(uuidSchema)
    .min(1)
    .max(8)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "Recommendation ids must be unique",
    }),
  allowStale: z.boolean().optional(),
  /** Phase 5a (D-129): required; the route checks it is live and can build every recommendation. */
  platform: platformIdSchema,
});
export type GenerateBody = z.infer<typeof generateBodySchema>;

/** Same order as `recommendationIds`. */
export const generateResponseSchema = z.object({ flowIds: z.array(uuidSchema) });
export type GenerateResponse = z.infer<typeof generateResponseSchema>;
