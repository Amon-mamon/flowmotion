import { describe, expect, it } from "vitest";

import { bugSummary, internalSummary, limitSummary, partialSummary, simulatedSummary } from "@/features/flows/fixtures";
import {
  coverageLine,
  headerLevelSentence,
  levelLabel,
  plural,
  testResultLine,
} from "@/features/flows/test-run-format";

describe("test-run-format (design.md Phase 4 exact copy)", () => {
  it("level labels", () => {
    expect(levelLabel("valid")).toBe("Valid");
    expect(levelLabel("simulated")).toBe("Simulated");
  });

  it("header sentence per latestTestRun state", () => {
    expect(headerLevelSentence(null)).toBe(
      "Passed Flow Motion's structure checks. It has not been tested with mock data yet.",
    );
    expect(headerLevelSentence(simulatedSummary)).toBe(
      "Every step passed with sample data in Flow Motion. Last step: add your credentials in n8n and run it once to go live.",
    );
    expect(headerLevelSentence(partialSummary)).toBe(
      "Passed Flow Motion's structure checks and its test on mock data. Some branches were not tested.",
    );
    expect(headerLevelSentence(bugSummary)).toBe(
      "Passed Flow Motion's structure checks. The last test on mock data found problems.",
    );
    expect(headerLevelSentence(limitSummary)).toBe(
      "Passed Flow Motion's structure checks. The last test on mock data could not finish.",
    );
    expect(headerLevelSentence(internalSummary)).toBe(
      "Passed Flow Motion's structure checks. The last test on mock data could not finish.",
    );
  });

  it("result line per state, with singular forms", () => {
    expect(testResultLine(null)).toBe("Not tested yet.");
    expect(testResultLine(limitSummary)).toBe(
      "The test stopped because the flow made too much data in the simulation.",
    );
    expect(testResultLine(internalSummary)).toBe("The test could not finish. Try again.");
    expect(testResultLine(bugSummary)).toBe("The test case found problems.");
    expect(testResultLine({ ...bugSummary, caseCount: 3, failedCaseCount: 2 })).toBe(
      "2 of 3 test cases found problems.",
    );
    expect(testResultLine(simulatedSummary)).toBe("All 2 test cases passed.");
    expect(testResultLine({ ...partialSummary, caseCount: 1, failedCaseCount: 0 })).toBe(
      "The test case passed.",
    );
  });

  it("coverage line uses the branch form and is null without a branch node", () => {
    expect(coverageLine({ covered: 0, total: 0 })).toBeNull();
    expect(coverageLine({ covered: 1, total: 1 })).toBe("1 of 1 branch tested.");
    expect(coverageLine({ covered: 2, total: 2 })).toBe("2 of 2 branches tested.");
    expect(coverageLine({ covered: 1, total: 2 })).toBe("1 of 2 branches tested.");
  });

  it("plural helper", () => {
    expect(plural(1, "test case", "test cases")).toBe("test case");
    expect(plural(0, "test case", "test cases")).toBe("test cases");
    expect(plural(2, "branch", "branches")).toBe("branches");
  });
});
