import { FLOW_COPY } from "@/features/flows/copy";
import type { TestLevel, TestRunSummary } from "@/schemas/test-run";

/**
 * Phase 4 (D-106, D-108): pure helpers for the test copy fixed by
 * docs/design.md ("Flow page" header, "Test tab"). Every sentence is plain
 * text; nothing here depends on React or the network.
 */

/** "test case" / "test cases", "branch" / "branches". */
export function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}

/** "Valid" / "Simulated" (design.md "Flow page" header). */
export function levelLabel(level: TestLevel): string {
  return level === "simulated" ? FLOW_COPY.simulatedBadge : FLOW_COPY.validBadge;
}

/**
 * The header sentence next to the level badge (design.md "Flow page" header):
 * no run, a simulated run, a passing Valid run with branches not tested, a
 * failing run, and a run that ended early.
 */
export function headerLevelSentence(run: TestRunSummary | null): string {
  if (run === null) return FLOW_COPY.validSentence;
  if (run.error !== null) return FLOW_COPY.validTestUnfinishedSentence;
  if (!run.passed) return FLOW_COPY.validFoundProblemsSentence;
  if (run.level === "simulated") return FLOW_COPY.simulatedSentence;
  return FLOW_COPY.validTestedSentence;
}

/**
 * The Test tab's result line (design.md "Test tab"): no run, a stopped run, a
 * run that could not finish, problems found, and every case passed.
 */
export function testResultLine(run: TestRunSummary | null): string {
  if (run === null) return "Not tested yet.";
  if (run.error === "limit") return "The test stopped because the flow made too much data in the simulation.";
  if (run.error === "internal") return "The test could not finish. Try again.";
  if (!run.passed) {
    if (run.caseCount === 1) return "The test case found problems.";
    return `${run.failedCaseCount} of ${run.caseCount} test cases found problems.`;
  }
  if (run.caseCount === 1) return "The test case passed.";
  return `All ${run.caseCount} test cases passed.`;
}

/** "<covered> of <total> branches tested." ("1 branch"); null when there is no branch node. */
export function coverageLine(coverage: { covered: number; total: number }): string | null {
  if (coverage.total === 0) return null;
  return `${coverage.covered} of ${coverage.total} ${plural(coverage.total, "branch", "branches")} tested.`;
}
