import { scan } from "@/lib/security/secret-scanner";
import type { SetupChecklist } from "@/schemas/flow";
import type { FlowSpec } from "@/schemas/flowspec";
import { credentialNameSchema } from "@/schemas/services";
import {
  COVERAGE_NOTES,
  MAX_TEST_BRANCHES,
  MAX_TESTRUN_BYTES,
  testRunSchema,
  type BranchCoverage,
  type DataPreview,
  type TestCaseResult,
  type TestRun,
  type TestRunSource,
  type TestSpec,
  type TestStepResult,
} from "@/schemas/test-run";

import { buildModel, outputLabels } from "./model";
import type { CaseRecord, SimulationResult, StepRecord } from "./run";
import type { JsonObject } from "./sample";
import { branchOutputs } from "./test-spec";
import { SIM_NOW, SIMULATOR_VERSION } from "./version";

/**
 * `buildTestRun` (contract section 11 "Phase 4" P3, P4): the raw simulation
 * result as the section 6 `TestRun` DTO, with the verdict and level
 * (docs/testing.md "Checks"). Every string goes through the secret scanner's
 * redaction (code-text mode); then the 512 KB cap; then `testRunSchema`.
 * Pure.
 */

export type TestRunBody = Omit<TestRun, "id" | "createdAt">;

export interface BuiltTestRun {
  run: TestRunBody;
  /** Strings replaced by their redacted form (only this count is logged). */
  redacted: number;
}

export const PREVIEW_TEXT_MAX = 1000;
const MAX_ITEM_COUNT = 1000;
const MAX_ACTION_COUNT = 1000;
const SCAN_PATH = "test-run.txt";
/** Placeholder id and time used only to validate the body before the database assigns them. */
const CHECK_ID = "00000000-0000-4000-8000-000000000000";
/** Room left for `id` and `createdAt` under the 512 KB cap. */
const CAP_MARGIN = 256;

export function dataPreview(items: readonly JsonObject[]): DataPreview {
  const first = items[0];
  const text = first === undefined ? "" : JSON.stringify(first, null, 2);
  return {
    text: text.length > PREVIEW_TEXT_MAX ? text.slice(0, PREVIEW_TEXT_MAX) : text,
    truncated: text.length > PREVIEW_TEXT_MAX,
    itemCount: Math.min(items.length, MAX_ITEM_COUNT),
  };
}

function stepStatus(record: StepRecord | undefined): TestStepResult["status"] {
  if (record === undefined || record.runs === 0) return "not_reached";
  if (record.problems.some((problem) => problem.rule !== "S2")) return "failed";
  if (record.stopped) return "stopped";
  return "passed";
}

function caseResult(
  model: ReturnType<typeof buildModel>,
  record: CaseRecord,
): TestCaseResult {
  const steps: TestStepResult[] = model.order.map((key) => {
    const node = model.byKey.get(key)!;
    const step = record.steps.get(key);
    const status = stepStatus(step);
    const reached = status !== "not_reached" && step !== undefined;
    const labels = outputLabels(node);
    const isTrigger = model.trigger?.key === key;
    return {
      nodeKey: node.key,
      label: node.label,
      nodeType: node.nodeType,
      position: model.position.get(key) ?? 1,
      status,
      itemsIn: step?.itemsIn ?? 0,
      itemsOut: step?.itemsOut ?? 0,
      branchesTaken:
        reached && labels.length > 1 ? [...step.outputsTaken].sort((a, b) => a - b).map((index) => labels[index] ?? "") : [],
      input: reached && !isTrigger ? dataPreview(step.firstInput ?? []) : null,
      output: reached ? dataPreview(step.firstOutput ?? []) : null,
      action:
        reached && step.action !== null
          ? { ...step.action, count: Math.max(1, Math.min(step.actionCount, MAX_ACTION_COUNT)) }
          : null,
      problems: (step?.problems ?? []).map((problem) => ({
        rule: problem.rule,
        severity: problem.rule === "S2" ? ("warning" as const) : ("error" as const),
        text: problem.text,
      })),
    };
  });
  return {
    id: record.id,
    name: record.name,
    passed: !steps.some((step) => step.status === "failed"),
    stopped: record.stopped,
    trigger: dataPreview([record.trigger]),
    steps,
  };
}

/** Applies the secret scanner's redaction to every string; returns how many changed. */
function redactStrings<T>(value: T): { value: T; count: number } {
  const cache = new Map<string, string>();
  let count = 0;
  const visit = (item: unknown): unknown => {
    if (typeof item === "string") {
      let redacted = cache.get(item);
      if (redacted === undefined) {
        redacted = scan(SCAN_PATH, item).redacted;
        cache.set(item, redacted);
      }
      if (redacted !== item) count += 1;
      return redacted;
    }
    if (Array.isArray(item)) return item.map(visit);
    if (item !== null && typeof item === "object") {
      return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, visit(child)]));
    }
    return item;
  };
  return { value: visit(value) as T, count };
}

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

/** The 512 KB cap: input previews, then output previews, become null from the last case backwards. */
function applySizeCap(run: TestRunBody): TestRunBody {
  const limit = MAX_TESTRUN_BYTES - CAP_MARGIN;
  if (bytes(run) <= limit) return run;
  const cases = run.cases.map((testCase) => ({ ...testCase, steps: testCase.steps.map((step) => ({ ...step })) }));
  const capped = { ...run, cases };
  for (const field of ["input", "output"] as const) {
    for (let caseIndex = cases.length - 1; caseIndex >= 0; caseIndex -= 1) {
      const steps = cases[caseIndex]!.steps;
      for (let stepIndex = steps.length - 1; stepIndex >= 0; stepIndex -= 1) {
        if (steps[stepIndex]![field] === null) continue;
        steps[stepIndex]![field] = null;
        if (bytes(capped) <= limit) return capped;
      }
    }
  }
  return capped;
}

export function buildTestRun(input: {
  spec: FlowSpec;
  testSpec: TestSpec;
  result: SimulationResult;
  checklist: SetupChecklist;
  source: TestRunSource;
}): BuiltTestRun {
  const { spec, testSpec, result, checklist, source } = input;
  const model = buildModel(spec);
  const cases = result.cases.map((record) => caseResult(model, record));

  const branches: BranchCoverage[] = [];
  for (const key of model.order) {
    const node = model.byKey.get(key)!;
    for (const { output, label } of branchOutputs(node)) {
      const coveredBy = result.branchHits.get(`${key}:${output}`) ?? [];
      const targeted = testSpec.cases.some((item) => item.target?.nodeKey === key && item.target.output === output);
      branches.push({
        nodeKey: key,
        label: node.label,
        output,
        outputLabel: label,
        covered: coveredBy.length > 0,
        coveredBy,
        note: coveredBy.length > 0 ? null : targeted ? COVERAGE_NOTES[1] : COVERAGE_NOTES[0],
      });
    }
  }
  const counted = branches.slice(0, MAX_TEST_BRANCHES);
  const failedCaseCount = cases.filter((item) => !item.passed).length;
  const steps = cases.flatMap((item) => item.steps);
  const covered = counted.filter((branch) => branch.covered).length;
  const passed = result.error === null && cases.length > 0 && failedCaseCount === 0;

  const body: TestRunBody = {
    level: passed && covered === counted.length ? "simulated" : "valid",
    passed,
    source,
    error: result.error,
    caseCount: cases.length,
    failedCaseCount,
    coverage: { covered, total: counted.length },
    problemCount: steps.filter((step) => step.problems.some((problem) => problem.severity === "error")).length,
    warningCount: steps.filter((step) => step.problems.some((problem) => problem.severity === "warning")).length,
    simulatorVersion: SIMULATOR_VERSION,
    cases,
    branches: counted,
    expectedSetup: {
      credentials: checklist.credentials
        .map((entry) => credentialNameSchema.safeParse(entry.name))
        .filter((parsed) => parsed.success)
        .map((parsed) => parsed.data),
      placeholders: checklist.placeholders.map((entry) => entry.name),
    },
  };

  const redacted = redactStrings(body);
  const capped = applySizeCap(redacted.value);
  // Validates the final body (the database assigns id and createdAt later).
  testRunSchema.parse({ ...capped, id: CHECK_ID, createdAt: SIM_NOW });
  return { run: capped, redacted: redacted.count };
}
