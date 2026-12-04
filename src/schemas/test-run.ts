import { z } from "zod";

import { fieldNameSchema, PLACEHOLDER_PATTERN, RESERVED_NAMES } from "@/lib/flowspec/values";
import {
  checkTestRunSummary,
  MAX_TEST_BRANCHES,
  MAX_TEST_CASES,
  testLevelSchema,
  testRunErrorSchema,
  testRunSourceSchema,
  testRunSummarySchema,
  testRunSummaryShape,
  type TestLevel,
  type TestRunError,
  type TestRunSource,
  type TestRunSummary,
} from "@/schemas/flow";
import { MAX_FLOW_NODES, nodeKeySchema } from "@/schemas/flowspec";
import { credentialNameSchema } from "@/schemas/services";

/**
 * Phase 4 test engine DTOs (D-102..D-110; docs/contract.md section 6 "Phase 4",
 * docs/testing.md). Runtime-neutral: shared by the simulator, the worker, the
 * route handlers and the frontend. Every string is built by our code from the
 * FlowSpec, the TestSpec and fixed sentences, never model output of its own.
 * Every object is strict.
 */

export {
  MAX_TEST_BRANCHES,
  MAX_TEST_CASES,
  testLevelSchema,
  testRunErrorSchema,
  testRunSourceSchema,
  testRunSummarySchema,
};
export type { TestLevel, TestRunError, TestRunSource, TestRunSummary };

// --- TestSpec (built by our code, never by the model; testing.md "TestSpec") ---

export const MAX_PAYLOAD_FIELDS = 50;
export const MAX_TESTSPEC_BYTES = 64 * 1024;
export const MAX_TESTRUN_BYTES = 512 * 1024;
/** Sample data caps (testing.md): strings at most 200 characters, object depth at most 8. */
export const MAX_SAMPLE_STRING = 200;
export const MAX_SAMPLE_DEPTH = 8;

const utf8Bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

/** `PayloadField`: a request field name found in the app's code (P1). Names only, never values. */
export const PAYLOAD_LOCATIONS = ["body", "query", "params"] as const;
export const payloadFieldSchema = z.strictObject({
  location: z.enum(PAYLOAD_LOCATIONS),
  name: fieldNameSchema,
});
export type PayloadField = z.infer<typeof payloadFieldSchema>;

export type SampleValue = string | number | boolean | null | SampleValue[] | { [key: string]: SampleValue };

/**
 * True when `value` is plain JSON sample data within the caps: finite numbers,
 * plain objects and arrays at most `MAX_SAMPLE_DEPTH` levels deep, strings and
 * keys at most `MAX_SAMPLE_STRING` characters, no reserved key. Iterative.
 */
export function isSampleData(value: unknown): value is SampleValue {
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    const item = current.value;
    if (item === null || typeof item === "boolean") continue;
    if (typeof item === "string") {
      if (item.length > MAX_SAMPLE_STRING) return false;
      continue;
    }
    if (typeof item === "number") {
      if (!Number.isFinite(item)) return false;
      continue;
    }
    if (typeof item !== "object") return false;
    if (current.depth >= MAX_SAMPLE_DEPTH) return false;
    if (Array.isArray(item)) {
      for (const child of item) stack.push({ value: child, depth: current.depth + 1 });
      continue;
    }
    const proto: unknown = Object.getPrototypeOf(item);
    if (proto !== Object.prototype && proto !== null) return false;
    for (const [key, child] of Object.entries(item)) {
      if (key.length > MAX_SAMPLE_STRING || RESERVED_NAMES.has(key)) return false;
      stack.push({ value: child, depth: current.depth + 1 });
    }
  }
  return true;
}

const isPlainObject = (value: unknown): boolean =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** One json object of sample data (an n8n item's `json`). */
export const sampleObjectSchema = z.custom<{ [key: string]: SampleValue }>(
  (value) => isPlainObject(value) && isSampleData(value),
  { message: "Not a sample data object" },
);

const caseIdSchema = z.string().regex(/^case-(?:[1-9]|1[0-2])$/);

export const testCaseSchema = z.strictObject({
  /** "case-1", "case-2", … in order. */
  id: caseIdSchema,
  /** Fixed by code: "Sample run", or "<node label>: <output label>". */
  name: z.string().min(1).max(120),
  /** null for "Sample run". */
  target: z.strictObject({ nodeKey: nodeKeySchema, output: z.number().int().min(0).max(16) }).nullable(),
  /** The json of the single trigger item. */
  trigger: sampleObjectSchema,
  /** Fake responses per tier-2 node key: 1..2 json objects. */
  mocks: z.record(nodeKeySchema, z.array(sampleObjectSchema).min(1).max(2)),
});
export type TestCase = z.infer<typeof testCaseSchema>;

export const testSpecSchema = z
  .strictObject({
    version: z.literal(1),
    payloadFields: z.array(payloadFieldSchema).max(MAX_PAYLOAD_FIELDS),
    cases: z.array(testCaseSchema).min(1).max(MAX_TEST_CASES),
  })
  .superRefine((spec, ctx) => {
    spec.cases.forEach((testCase, index) => {
      if (testCase.id !== `case-${index + 1}`) {
        ctx.addIssue({ code: "custom", message: "Case ids must be case-1, case-2, … in order", path: ["cases", index, "id"] });
      }
    });
    if (utf8Bytes(spec) > MAX_TESTSPEC_BYTES) ctx.addIssue({ code: "custom", message: "TestSpec too large" });
  });
export type TestSpec = z.infer<typeof testSpecSchema>;

// --- TestRun (section 6 "Phase 4"; built by buildTestRun, P3) ---

export const dataPreviewSchema = z.strictObject({
  /** JSON of the first item, 2-space indent, cut to 1,000 characters. */
  text: z.string().max(1000),
  truncated: z.boolean(),
  itemCount: z.number().int().min(0).max(1000),
});
export type DataPreview = z.infer<typeof dataPreviewSchema>;

export const TEST_PROBLEM_RULES = ["S1", "S2", "S3"] as const;
export const testProblemSchema = z
  .strictObject({
    rule: z.enum(TEST_PROBLEM_RULES),
    severity: z.enum(["error", "warning"]),
    /** Sentence written by code (section 11 "Phase 4" P3). */
    text: z.string().min(1).max(300),
  })
  .refine((problem) => (problem.rule === "S2") === (problem.severity === "warning"), {
    message: "S2 is the only warning; S1 and S3 are errors",
  });
export type TestProblem = z.infer<typeof testProblemSchema>;

export const STEP_ACTION_KINDS = ["send", "write", "call", "read", "reply"] as const;
export const stepActionSchema = z.strictObject({
  kind: z.enum(STEP_ACTION_KINDS),
  /** e.g. "Would send an email to YOUR_TEAM_EMAIL". */
  text: z.string().min(1).max(300),
  fields: z
    .array(z.strictObject({ name: z.string().min(1).max(64), value: z.string().max(300) }))
    .max(20),
  /** How many times it would happen in this case. */
  count: z.number().int().min(1).max(1000),
});
export type StepAction = z.infer<typeof stepActionSchema>;

export const TEST_STEP_STATUSES = ["passed", "failed", "not_reached", "stopped"] as const;
export const testStepStatusSchema = z.enum(TEST_STEP_STATUSES);
export type TestStepStatus = z.infer<typeof testStepStatusSchema>;

/** Display strings derived from the FlowSpec; may carry a redaction marker, so no pattern. */
const displayString = (max: number) => z.string().min(1).max(max);

export const testStepResultSchema = z
  .strictObject({
    nodeKey: displayString(100),
    label: displayString(100),
    /** Full n8n type. */
    nodeType: displayString(200),
    /** 1-based, canvas order. */
    position: z.number().int().min(1).max(MAX_FLOW_NODES),
    status: testStepStatusSchema,
    itemsIn: z.number().int().nonnegative(),
    itemsOut: z.number().int().nonnegative(),
    /** Output labels that got items; [] for 1-output nodes. */
    branchesTaken: z.array(z.string().max(100)).max(20),
    /** null when not_reached or dropped by the size cap. */
    input: dataPreviewSchema.nullable(),
    output: dataPreviewSchema.nullable(),
    /** Tier-2 nodes and respondToWebhook. */
    action: stepActionSchema.nullable(),
    problems: z.array(testProblemSchema).max(10),
  })
  .superRefine((step, ctx) => {
    const hasError = step.problems.some((problem) => problem.severity === "error");
    if ((step.status === "failed") !== hasError) {
      ctx.addIssue({ code: "custom", message: "A step fails exactly when it has an error" });
    }
    if (step.status === "not_reached" && (step.input !== null || step.output !== null || step.action !== null)) {
      ctx.addIssue({ code: "custom", message: "A step that was not reached has no data or action" });
    }
  });
export type TestStepResult = z.infer<typeof testStepResultSchema>;

export const testCaseResultSchema = z
  .strictObject({
    id: caseIdSchema,
    name: z.string().min(1).max(120),
    passed: z.boolean(),
    /** Reached stopAndError. */
    stopped: z.boolean(),
    trigger: dataPreviewSchema,
    /** Every node once, canvas order. */
    steps: z.array(testStepResultSchema).max(MAX_FLOW_NODES),
  })
  .superRefine((testCase, ctx) => {
    const failed = testCase.steps.some((step) => step.status === "failed");
    if (testCase.passed === failed) {
      ctx.addIssue({ code: "custom", message: "A case passes exactly when none of its steps has an error" });
    }
  });
export type TestCaseResult = z.infer<typeof testCaseResultSchema>;

/** Exact sentences (section 11 "Phase 4" P3), uncovered branches only. */
export const COVERAGE_NOTES = [
  "Flow Motion could not build sample data that takes this branch.",
  "No test case reached this branch.",
] as const;

export const branchCoverageSchema = z
  .strictObject({
    nodeKey: displayString(100),
    label: displayString(100),
    output: z.number().int().min(0).max(16),
    /** "true", "false", case value, "fallback", "kept", "removed". */
    outputLabel: z.string().max(100),
    covered: z.boolean(),
    coveredBy: z.array(caseIdSchema).max(MAX_TEST_CASES),
    note: z.enum(COVERAGE_NOTES).nullable(),
  })
  .superRefine((branch, ctx) => {
    if (branch.covered !== branch.coveredBy.length > 0) {
      ctx.addIssue({ code: "custom", message: "covered must match coveredBy" });
    }
    if (branch.covered !== (branch.note === null)) {
      ctx.addIssue({ code: "custom", message: "Only an uncovered branch has a note" });
    }
  });
export type BranchCoverage = z.infer<typeof branchCoverageSchema>;

export const expectedSetupSchema = z.strictObject({
  /** Checklist order. */
  credentials: z.array(credentialNameSchema).max(MAX_FLOW_NODES),
  /** YOUR_… tokens, checklist order. */
  placeholders: z.array(z.string().regex(PLACEHOLDER_PATTERN)).max(200),
});
export type ExpectedSetup = z.infer<typeof expectedSetupSchema>;

export const testRunSchema = z
  .strictObject({
    ...testRunSummaryShape,
    simulatorVersion: z.string().min(1).max(20),
    cases: z.array(testCaseResultSchema).max(MAX_TEST_CASES),
    branches: z.array(branchCoverageSchema).max(MAX_TEST_BRANCHES),
    expectedSetup: expectedSetupSchema,
  })
  .superRefine((run, ctx) => {
    checkTestRunSummary(run, ctx);
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    if (run.caseCount !== run.cases.length) issue("caseCount does not match cases");
    if (run.failedCaseCount !== run.cases.filter((testCase) => !testCase.passed).length) {
      issue("failedCaseCount does not match cases");
    }
    if (run.coverage.total !== run.branches.length) issue("coverage.total does not match branches");
    if (run.coverage.covered !== run.branches.filter((branch) => branch.covered).length) {
      issue("coverage.covered does not match branches");
    }
    const steps = run.cases.flatMap((testCase) => testCase.steps);
    const withSeverity = (severity: TestProblem["severity"]) =>
      steps.filter((step) => step.problems.some((problem) => problem.severity === severity)).length;
    if (run.problemCount !== withSeverity("error")) issue("problemCount does not match the steps");
    if (run.warningCount !== withSeverity("warning")) issue("warningCount does not match the steps");
    if (utf8Bytes(run) > MAX_TESTRUN_BYTES) issue("TestRun too large");
  });
export type TestRun = z.infer<typeof testRunSchema>;

/** GET and POST /api/flows/:id/test. POST never returns null. */
export const testRunResponseSchema = z.strictObject({ testRun: testRunSchema.nullable() });
export type TestRunResponse = z.infer<typeof testRunResponseSchema>;
