import { describe, expect, it } from "vitest";

import { FEEDBACK_RULES } from "@/lib/jobs/types";
import { FEEDBACK_HINTS } from "@/lib/generation/prompt";
import { flowSpecDraftSchema, legacyTestSpecSchema } from "@/schemas/flowspec";
import {
  branchCoverageSchema,
  COVERAGE_NOTES,
  dataPreviewSchema,
  MAX_TESTRUN_BYTES,
  payloadFieldSchema,
  stepActionSchema,
  testCaseResultSchema,
  testLevelSchema,
  testProblemSchema,
  testRunErrorSchema,
  testRunResponseSchema,
  testRunSchema,
  testRunSummarySchema,
  testSpecSchema,
  testStepResultSchema,
  type TestRun,
  type TestSpec,
} from "@/schemas/test-run";

const ID = "00000000-0000-4000-8000-000000000001";
const AT = "2026-12-04T10:00:00.000Z";

const spec = (): TestSpec => ({
  version: 1,
  payloadFields: [{ location: "body", name: "fullName" }],
  cases: [
    {
      id: "case-1",
      name: "Sample run",
      target: null,
      trigger: { body: { fullName: "Alex Morgan", amount: 42 }, headers: { "content-type": "application/json" } },
      mocks: { notify: [{ ok: true, ts: "1768467600.000100" }] },
    },
    {
      id: "case-2",
      name: "Check paid: false",
      target: { nodeKey: "check_paid", output: 1 },
      trigger: { body: { isPaid: false } },
      mocks: {},
    },
  ],
});

const preview = { text: "{\n  \"ok\": true\n}", truncated: false, itemCount: 1 };

const passedStep = {
  nodeKey: "notify",
  label: "Notify",
  nodeType: "n8n-nodes-base.slack",
  position: 2,
  status: "passed" as const,
  itemsIn: 1,
  itemsOut: 1,
  branchesTaken: [],
  input: preview,
  output: preview,
  action: {
    kind: "send" as const,
    text: "Would post a Slack message to YOUR_SLACK_CHANNEL",
    fields: [{ name: "Text", value: "New order from Alex Morgan" }],
    count: 1,
  },
  problems: [],
};

const run = (): TestRun => ({
  id: ID,
  level: "simulated",
  passed: true,
  createdAt: AT,
  source: "user",
  error: null,
  caseCount: 1,
  failedCaseCount: 0,
  coverage: { covered: 2, total: 2 },
  problemCount: 0,
  warningCount: 0,
  simulatorVersion: "1",
  cases: [{ id: "case-1", name: "Sample run", passed: true, stopped: false, trigger: preview, steps: [passedStep] }],
  branches: [
    { nodeKey: "check", label: "Check", output: 0, outputLabel: "true", covered: true, coveredBy: ["case-1"], note: null },
    { nodeKey: "check", label: "Check", output: 1, outputLabel: "false", covered: true, coveredBy: ["case-1"], note: null },
  ],
  expectedSetup: { credentials: ["Slack"], placeholders: ["YOUR_SLACK_CHANNEL"] },
});

describe("Phase 4 test-run schemas (contract section 6, testing.md)", () => {
  it("enums", () => {
    expect(testLevelSchema.options).toEqual(["valid", "simulated"]);
    expect(testRunErrorSchema.options).toEqual(["limit", "internal"]);
  });

  it("PayloadField: FieldName only, reserved names refused", () => {
    expect(payloadFieldSchema.safeParse({ location: "query", name: "page_2" }).success).toBe(true);
    expect(payloadFieldSchema.safeParse({ location: "headers", name: "x" }).success).toBe(false);
    expect(payloadFieldSchema.safeParse({ location: "body", name: "__proto__" }).success).toBe(false);
    expect(payloadFieldSchema.safeParse({ location: "body", name: "a".repeat(65) }).success).toBe(false);
    expect(payloadFieldSchema.safeParse({ location: "body", name: "full-name" }).success).toBe(false);
    expect(payloadFieldSchema.safeParse({ location: "body", name: "x", extra: 1 }).success).toBe(false);
  });

  it("TestSpec: valid shape, version, case count and ordered ids", () => {
    expect(testSpecSchema.safeParse(spec()).success).toBe(true);
    expect(testSpecSchema.safeParse({ ...spec(), version: 2 }).success).toBe(false);
    expect(testSpecSchema.safeParse({ ...spec(), cases: [] }).success).toBe(false);
    const thirteen = Array.from({ length: 13 }, (_, i) => ({ ...spec().cases[0]!, id: `case-${i + 1}` }));
    expect(testSpecSchema.safeParse({ ...spec(), cases: thirteen }).success).toBe(false);
    const swapped = spec();
    swapped.cases.reverse();
    expect(testSpecSchema.safeParse(swapped).success).toBe(false);
    expect(testSpecSchema.safeParse({ ...spec(), extra: true }).success).toBe(false);
    const fiftyOne = Array.from({ length: 51 }, (_, i) => ({ location: "body", name: `f${i}` }));
    expect(testSpecSchema.safeParse({ ...spec(), payloadFields: fiftyOne }).success).toBe(false);
  });

  it("TestSpec: sample data caps (string 200, depth 8, reserved keys, objects only)", () => {
    const withTrigger = (trigger: unknown) => {
      const value = spec();
      (value.cases[0] as { trigger: unknown }).trigger = trigger;
      return testSpecSchema.safeParse(value).success;
    };
    expect(withTrigger({ text: "a".repeat(200) })).toBe(true);
    expect(withTrigger({ text: "a".repeat(201) })).toBe(false);
    expect(withTrigger({ ["k".repeat(201)]: 1 })).toBe(false);
    const nest = (depth: number): unknown => (depth === 0 ? 1 : { a: nest(depth - 1) });
    expect(withTrigger(nest(8))).toBe(true);
    expect(withTrigger(nest(9))).toBe(false);
    expect(withTrigger(JSON.parse('{"__proto__": {"x": 1}}'))).toBe(false);
    expect(withTrigger(["not", "an", "object"])).toBe(false);
    expect(withTrigger("text")).toBe(false);
    expect(withTrigger({ n: Number.NaN })).toBe(false);
    expect(withTrigger({})).toBe(true);
  });

  it("TestSpec: mocks are 1..2 objects per node key; 64 KB cap", () => {
    const withMocks = (mocks: unknown) => {
      const value = spec();
      (value.cases[0] as { mocks: unknown }).mocks = mocks;
      return testSpecSchema.safeParse(value).success;
    };
    expect(withMocks({ notify: [{ a: 1 }, { a: 2 }] })).toBe(true);
    expect(withMocks({ notify: [] })).toBe(false);
    expect(withMocks({ notify: [{}, {}, {}] })).toBe(false);
    expect(withMocks({ notify: [1] })).toBe(false);
    expect(withMocks({ "Not A Key": [{}] })).toBe(false);
    const big = spec();
    big.cases = Array.from({ length: 12 }, (_, i) => ({
      ...spec().cases[0]!,
      id: `case-${i + 1}`,
      trigger: Object.fromEntries(Array.from({ length: 40 }, (_, j) => [`f${j}`, "x".repeat(200)])),
    }));
    expect(testSpecSchema.safeParse(big).success).toBe(false);
  });

  it("DataPreview, TestProblem, StepAction caps", () => {
    expect(dataPreviewSchema.safeParse({ text: "a".repeat(1000), truncated: true, itemCount: 1000 }).success).toBe(true);
    expect(dataPreviewSchema.safeParse({ text: "a".repeat(1001), truncated: true, itemCount: 1 }).success).toBe(false);
    expect(dataPreviewSchema.safeParse({ ...preview, itemCount: 1001 }).success).toBe(false);
    expect(testProblemSchema.safeParse({ rule: "S1", severity: "error", text: "Reads $json.x but the data it receives has no such field." }).success).toBe(true);
    expect(testProblemSchema.safeParse({ rule: "S2", severity: "warning", text: "w" }).success).toBe(true);
    expect(testProblemSchema.safeParse({ rule: "S2", severity: "error", text: "w" }).success).toBe(false);
    expect(testProblemSchema.safeParse({ rule: "S3", severity: "warning", text: "w" }).success).toBe(false);
    expect(testProblemSchema.safeParse({ rule: "S4", severity: "error", text: "w" }).success).toBe(false);
    expect(testProblemSchema.safeParse({ rule: "S1", severity: "error", text: "a".repeat(301) }).success).toBe(false);
    expect(stepActionSchema.safeParse(passedStep.action).success).toBe(true);
    expect(stepActionSchema.safeParse({ ...passedStep.action, count: 0 }).success).toBe(false);
    expect(stepActionSchema.safeParse({ ...passedStep.action, kind: "delete" }).success).toBe(false);
    const fields = Array.from({ length: 21 }, (_, i) => ({ name: `f${i}`, value: "v" }));
    expect(stepActionSchema.safeParse({ ...passedStep.action, fields }).success).toBe(false);
  });

  it("TestStepResult: failed exactly with an error; not_reached carries no data", () => {
    expect(testStepResultSchema.safeParse(passedStep).success).toBe(true);
    const s1 = { rule: "S1", severity: "error", text: "Reads $json.x but the data it receives has no such field." };
    const s2 = { rule: "S2", severity: "warning", text: "Reads body.full_name, but your app's code uses fullName." };
    expect(testStepResultSchema.safeParse({ ...passedStep, status: "failed", problems: [s1] }).success).toBe(true);
    expect(testStepResultSchema.safeParse({ ...passedStep, status: "passed", problems: [s1] }).success).toBe(false);
    expect(testStepResultSchema.safeParse({ ...passedStep, status: "failed", problems: [s2] }).success).toBe(false);
    expect(testStepResultSchema.safeParse({ ...passedStep, problems: [s2] }).success).toBe(true);
    const notReached = { ...passedStep, status: "not_reached", itemsIn: 0, itemsOut: 0, input: null, output: null, action: null };
    expect(testStepResultSchema.safeParse(notReached).success).toBe(true);
    expect(testStepResultSchema.safeParse({ ...notReached, output: preview }).success).toBe(false);
    expect(testStepResultSchema.safeParse({ ...passedStep, position: 0 }).success).toBe(false);
  });

  it("TestCaseResult: passes exactly when no step failed", () => {
    const base = run().cases[0]!;
    expect(testCaseResultSchema.safeParse(base).success).toBe(true);
    const failedStep = { ...passedStep, status: "failed", problems: [{ rule: "S3", severity: "error", text: "t" }] };
    expect(testCaseResultSchema.safeParse({ ...base, steps: [failedStep] }).success).toBe(false);
    expect(testCaseResultSchema.safeParse({ ...base, passed: false, steps: [failedStep] }).success).toBe(true);
    expect(testCaseResultSchema.safeParse({ ...base, id: "case-13" }).success).toBe(false);
  });

  it("BranchCoverage: covered matches coveredBy; only uncovered has an exact note", () => {
    const covered = run().branches[0]!;
    expect(branchCoverageSchema.safeParse(covered).success).toBe(true);
    const uncovered = { ...covered, covered: false, coveredBy: [], note: COVERAGE_NOTES[0] };
    expect(branchCoverageSchema.safeParse(uncovered).success).toBe(true);
    expect(branchCoverageSchema.safeParse({ ...uncovered, note: COVERAGE_NOTES[1] }).success).toBe(true);
    expect(branchCoverageSchema.safeParse({ ...uncovered, note: "Something else." }).success).toBe(false);
    expect(branchCoverageSchema.safeParse({ ...uncovered, note: null }).success).toBe(false);
    expect(branchCoverageSchema.safeParse({ ...covered, note: COVERAGE_NOTES[0] }).success).toBe(false);
    expect(branchCoverageSchema.safeParse({ ...covered, coveredBy: [] }).success).toBe(false);
  });

  it("TestRun: a simulated passing run parses; summary counters must match the body", () => {
    expect(testRunSchema.safeParse(run()).success).toBe(true);
    expect(testRunSchema.safeParse({ ...run(), caseCount: 2 }).success).toBe(false);
    expect(testRunSchema.safeParse({ ...run(), coverage: { covered: 1, total: 2 } }).success).toBe(false);
    expect(testRunSchema.safeParse({ ...run(), warningCount: 1 }).success).toBe(false);
    expect(testRunSchema.safeParse({ ...run(), expectedSetup: { credentials: ["Nope"], placeholders: [] } }).success).toBe(false);
    expect(testRunSchema.safeParse({ ...run(), expectedSetup: { credentials: [], placeholders: ["slack"] } }).success).toBe(false);
    expect(testRunSchema.safeParse({ ...run(), extra: 1 }).success).toBe(false);
  });

  it("TestRun: verdict and level rules (testing.md Checks)", () => {
    const uncovered = run();
    uncovered.branches[1] = { ...uncovered.branches[1]!, covered: false, coveredBy: [], note: COVERAGE_NOTES[0] };
    // Passing with a branch uncovered: valid, never simulated.
    expect(testRunSchema.safeParse({ ...uncovered, coverage: { covered: 1, total: 2 } }).success).toBe(false);
    expect(testRunSchema.safeParse({ ...uncovered, level: "valid", coverage: { covered: 1, total: 2 } }).success).toBe(true);
    // Not passed while every case passes and no error: refused.
    expect(testRunSchema.safeParse({ ...run(), level: "valid", passed: false }).success).toBe(false);
    // A run error: not passed, level valid.
    expect(testRunSchema.safeParse({ ...run(), error: "limit" }).success).toBe(false);
    expect(testRunSchema.safeParse({ ...run(), error: "limit", passed: false, level: "valid" }).success).toBe(true);
    // caseCount 0 only with an error.
    const empty = { ...run(), cases: [], caseCount: 0, passed: false, level: "valid" as const };
    expect(testRunSchema.safeParse(empty).success).toBe(false);
    expect(testRunSchema.safeParse({ ...empty, error: "internal" }).success).toBe(true);
    // A failed case.
    const failed = run();
    failed.cases[0] = {
      ...failed.cases[0]!,
      passed: false,
      steps: [{ ...passedStep, status: "failed", problems: [{ rule: "S1", severity: "error", text: "t" }] }],
    };
    expect(testRunSchema.safeParse({ ...failed, failedCaseCount: 1, problemCount: 1, passed: false, level: "valid" }).success).toBe(true);
    expect(testRunSchema.safeParse({ ...failed, failedCaseCount: 1, problemCount: 0, passed: false, level: "valid" }).success).toBe(false);
  });

  it("TestRun: 512 KB cap", () => {
    const big = run();
    const longPreview = { text: "a".repeat(1000), truncated: true, itemCount: 1 };
    const step = { ...passedStep, input: longPreview, output: longPreview };
    big.cases = Array.from({ length: 12 }, (_, i) => ({
      id: `case-${i + 1}`,
      name: "Sample run",
      passed: true,
      stopped: false,
      trigger: longPreview,
      steps: Array.from({ length: 40 }, () => step),
    }));
    big.caseCount = 12;
    expect(JSON.stringify(big).length).toBeGreaterThan(MAX_TESTRUN_BYTES);
    expect(testRunSchema.safeParse(big).success).toBe(false);
  });

  it("TestRunSummary is the run's summary fields and refuses the body", () => {
    const full: Partial<TestRun> = run();
    delete full.simulatorVersion;
    delete full.cases;
    delete full.branches;
    delete full.expectedSetup;
    const summary = full;
    expect(testRunSummarySchema.safeParse(summary).success).toBe(true);
    expect(testRunSummarySchema.safeParse({ ...summary, source: "cron" }).success).toBe(false);
    expect(testRunSummarySchema.safeParse({ ...summary, cases: [] }).success).toBe(false);
    expect(testRunSummarySchema.safeParse({ ...summary, coverage: { covered: 3, total: 2 } }).success).toBe(false);
    expect(testRunSummarySchema.safeParse({ ...summary, failedCaseCount: 2 }).success).toBe(false);
  });

  it("TestRunResponse: run or null", () => {
    expect(testRunResponseSchema.safeParse({ testRun: run() }).success).toBe(true);
    expect(testRunResponseSchema.safeParse({ testRun: null }).success).toBe(true);
    expect(testRunResponseSchema.safeParse({}).success).toBe(false);
  });
});

describe("Phase 4 FlowSpec and feedback changes (D-102, D-104)", () => {
  const draft = {
    version: 1,
    name: "Order alerts",
    description: "Posts a message when an order arrives.",
    nodes: [],
    edges: [],
  };

  it("FlowSpecDraft.tests is optional; the legacy shape still parses when present", () => {
    expect(flowSpecDraftSchema.safeParse(draft).success).toBe(true);
    const legacy = {
      cases: [
        { name: "Happy path", trigger: { kind: "manual", payload: {} }, mocks: {}, expect: { reachedNodes: ["start"] } },
      ],
    };
    expect(legacyTestSpecSchema.safeParse(legacy).success).toBe(true);
    expect(flowSpecDraftSchema.safeParse({ ...draft, tests: legacy }).success).toBe(true);
    expect(flowSpecDraftSchema.safeParse({ ...draft, tests: { cases: "x" } }).success).toBe(false);
  });

  it("FEEDBACK_RULES gains S1 and S3 with the exact G4 hints; F11 stays", () => {
    expect(FEEDBACK_RULES).toContain("S1");
    expect(FEEDBACK_RULES).toContain("S3");
    expect(FEEDBACK_RULES).not.toContain("S2");
    expect(FEEDBACK_RULES).toContain("F11");
    expect(FEEDBACK_HINTS.S1).toBe(
      "a step reads a field that does not exist on the data it receives; webhook data is under $json.body.<field>, and fields an earlier Set or Rename Keys step removed or renamed are gone",
    );
    expect(FEEDBACK_HINTS.S3).toBe(
      "a step uses a value of the wrong type; gt, gte, lt and lte compare numbers, isTrue and isFalse need true or false, splitOut needs a list, and dateTime format needs a date",
    );
  });
});
