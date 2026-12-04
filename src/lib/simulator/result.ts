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

import { buildModel, outputLabels, shortType } from "./model";
import type { CaseRecord, SimulationResult, StepRecord } from "./run";
import type { JsonObject } from "./sample";
import { branchOutputs } from "./test-spec";
import { REDACT_LOOKAHEAD, SIM_NOW, SIMULATOR_VERSION } from "./version";

/**
 * `buildTestRun` (contract section 11 "Phase 4" P3, P4): the raw simulation
 * result as the section 6 `TestRun` DTO, with the verdict and level
 * (docs/testing.md "Checks"). Every string goes through the secret scanner's
 * redaction (code-text mode) before it is cut to its display cap, and again
 * after (S4-3); then the 512 KB cap; then `testRunSchema`. Never throws on a
 * run of a checked FlowSpec: oversized output degrades (R4-4). Pure.
 */

export type TestRunBody = Omit<TestRun, "id" | "createdAt">;

export interface BuiltTestRun {
  run: TestRunBody;
  /** Strings replaced by their redacted form (only this count is logged). */
  redacted: number;
  /** Cases dropped by the 512 KB cap (only this count is logged). */
  droppedCases: number;
}

export const PREVIEW_TEXT_MAX = 1000;
const MAX_ITEM_COUNT = 1000;
const MAX_ACTION_COUNT = 1000;
const ACTION_TEXT_MAX = 300;
const FIELD_NAME_MAX = 64;
const FIELD_VALUE_MAX = 300;
const PROBLEM_TEXT_MAX = 300;
const SCAN_PATH = "test-run.txt";
/** Placeholder id and time used only to validate the body before the database assigns them. */
const CHECK_ID = "00000000-0000-4000-8000-000000000000";
/** Room left for `id` and `createdAt` under the 512 KB cap. */
const CAP_MARGIN = 256;

/**
 * The secret scanner's redaction with a count. `cut` redacts before it cuts
 * (looking `REDACT_LOOKAHEAD` characters past the cap, so a secret across the
 * cut is caught whole) and re-checks the kept text (S4-3).
 */
export class Redactor {
  count = 0;
  private readonly cache = new Map<string, string>();

  clean(text: string): string {
    let redacted = this.cache.get(text);
    if (redacted === undefined) {
      redacted = scan(SCAN_PATH, text).redacted;
      this.cache.set(text, redacted);
    }
    if (redacted !== text) this.count += 1;
    return redacted;
  }

  cut(text: string, max: number): { text: string; truncated: boolean } {
    const windowed = text.length > max + REDACT_LOOKAHEAD;
    const redacted = this.clean(windowed ? text.slice(0, max + REDACT_LOOKAHEAD) : text);
    let kept = redacted.length > max ? redacted.slice(0, max) : redacted;
    kept = this.clean(kept);
    if (kept.length > max) kept = kept.slice(0, max);
    return { text: kept, truncated: windowed || redacted.length > max };
  }
}

export function dataPreview(items: readonly JsonObject[], redactor: Redactor = new Redactor()): DataPreview {
  const first = items[0];
  const text = first === undefined ? "" : JSON.stringify(first, null, 2);
  const cut = redactor.cut(text, PREVIEW_TEXT_MAX);
  return {
    text: cut.text,
    truncated: cut.truncated,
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
  redactor: Redactor,
): TestCaseResult {
  const preview = (items: readonly JsonObject[]) => dataPreview(items, redactor);
  const capped = (text: string, max: number) => redactor.cut(text, max).text;
  const steps: TestStepResult[] = model.order.map((key) => {
    const node = model.byKey.get(key)!;
    const step = record.steps.get(key);
    const status = stepStatus(step);
    const reached = status !== "not_reached" && step !== undefined;
    // R4-1: a filter's one output is shown as "kept" and/or "removed" (branchOutputs labels).
    const labels =
      shortType(node.nodeType) === "filter" ? branchOutputs(node).map((branch) => branch.label) : outputLabels(node);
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
      input: reached && !isTrigger ? preview(step.firstInput ?? []) : null,
      output: reached ? preview(step.firstOutput ?? []) : null,
      action:
        reached && step.action !== null
          ? {
              kind: step.action.kind,
              text: capped(step.action.text, ACTION_TEXT_MAX),
              fields: step.action.fields.map((field) => ({
                name: capped(field.name, FIELD_NAME_MAX),
                value: capped(field.value, FIELD_VALUE_MAX),
              })),
              count: Math.max(1, Math.min(step.actionCount, MAX_ACTION_COUNT)),
            }
          : null,
      problems: (step?.problems ?? []).map((problem) => ({
        rule: problem.rule,
        severity: problem.rule === "S2" ? ("warning" as const) : ("error" as const),
        text: capped(problem.text, PROBLEM_TEXT_MAX),
      })),
    };
  });
  return {
    id: record.id,
    name: record.name,
    passed: !steps.some((step) => step.status === "failed"),
    stopped: record.stopped,
    trigger: preview([record.trigger]),
    steps,
  };
}

/**
 * Applies the secret scanner's redaction to every string. A redacted string
 * never grows past the original's length, so every schema cap still holds
 * (R4-4).
 */
function redactStrings<T>(value: T, redactor: Redactor): T {
  const visit = (item: unknown): unknown => {
    if (typeof item === "string") {
      const redacted = redactor.clean(item);
      return redacted.length > item.length ? redacted.slice(0, item.length) : redacted;
    }
    if (Array.isArray(item)) return item.map(visit);
    if (item !== null && typeof item === "object") {
      return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, visit(child)]));
    }
    return item;
  };
  return visit(value) as T;
}

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * The 512 KB cap (testing.md "Limits"): input previews, then output
 * previews, become null from the last case backwards; then action fields are
 * emptied the same way; then whole cases are dropped from the end, passing
 * cases first, always keeping the first case and one failing case, so the
 * verdict and the level stay true (R4-4). Counts follow the kept cases.
 */
function applySizeCap(run: TestRunBody): { run: TestRunBody; droppedCases: number } {
  const limit = MAX_TESTRUN_BYTES - CAP_MARGIN;
  // The size is kept up to date by difference (linear, not one full measure per change).
  let size = bytes(run);
  if (size <= limit) return { run, droppedCases: 0 };
  const cases = run.cases.map((testCase) => ({ ...testCase, steps: testCase.steps.map((step) => ({ ...step })) }));
  const capped = { ...run, cases };
  for (const field of ["input", "output", "action"] as const) {
    for (let caseIndex = cases.length - 1; caseIndex >= 0; caseIndex -= 1) {
      const steps = cases[caseIndex]!.steps;
      for (let stepIndex = steps.length - 1; stepIndex >= 0; stepIndex -= 1) {
        const step = steps[stepIndex]!;
        if (field === "action") {
          if (step.action === null || step.action.fields.length === 0) continue;
          size -= bytes(step.action.fields) - bytes([]);
          step.action = { ...step.action, fields: [] };
        } else {
          const value = step[field];
          if (value === null) continue;
          size -= bytes(value) - bytes(null);
          step[field] = null;
        }
        if (size <= limit && bytes(capped) <= limit) return { run: capped, droppedCases: 0 };
      }
    }
  }
  let kept = [...cases];
  const firstFailing = kept.findIndex((testCase) => !testCase.passed);
  for (const passing of [true, false]) {
    for (let index = kept.length - 1; index >= 1 && size > limit; index -= 1) {
      const testCase = kept[index]!;
      if (testCase.passed !== passing || (!passing && cases.indexOf(testCase) === firstFailing)) continue;
      size -= bytes(testCase) + 1;
      kept = kept.filter((item) => item !== testCase);
    }
  }
  const steps = kept.flatMap((testCase) => testCase.steps);
  const withSeverity = (severity: "error" | "warning") =>
    steps.filter((step) => step.problems.some((problem) => problem.severity === severity)).length;
  return {
    run: {
      ...capped,
      cases: kept,
      caseCount: kept.length,
      failedCaseCount: kept.filter((testCase) => !testCase.passed).length,
      problemCount: withSeverity("error"),
      warningCount: withSeverity("warning"),
    },
    droppedCases: cases.length - kept.length,
  };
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
  const redactor = new Redactor();
  const cases = result.cases.map((record) => caseResult(model, record, redactor));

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

  const redacted = redactStrings(body, redactor);
  const capped = applySizeCap(redacted);
  // Validates the final body (the database assigns id and createdAt later).
  testRunSchema.parse({ ...capped.run, id: CHECK_ID, createdAt: SIM_NOW });
  return { run: capped.run, redacted: redactor.count, droppedCases: capped.droppedCases };
}
