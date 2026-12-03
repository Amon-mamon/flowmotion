import { describe, expect, it } from "vitest";

import { COPY, failedMessage } from "@/features/analysis/copy";
import type { JobErrorCode } from "@/features/analysis/schemas";

describe("failedMessage (design.md exact copy)", () => {
  it("JOB_EXPIRED (D-29)", () => {
    expect(failedMessage("JOB_EXPIRED")).toBe("This analysis stopped making progress and was cancelled. Try again.");
  });

  it("AI_UNAVAILABLE (D-35)", () => {
    expect(failedMessage("AI_UNAVAILABLE")).toBe(
      "The AI service did not respond. Your security findings and detected signals are saved below. Try again later.",
    );
  });

  it("INTERNAL and null fall back to the generic message", () => {
    expect(failedMessage("INTERNAL")).toBe("Something went wrong during analysis. Try again.");
    expect(failedMessage(null)).toBe("Something went wrong during analysis. Try again.");
  });

  it("an unknown code (newer server) falls back to the INTERNAL message", () => {
    expect(failedMessage("SOMETHING_NEW" as unknown as JobErrorCode)).toBe(
      "Something went wrong during analysis. Try again.",
    );
  });
});

describe("services and readiness copy (design.md, Phase 3d, exact)", () => {
  it("services found strip", () => {
    expect(COPY.servicesFoundLabel).toBe("Services found in your app");
    expect(COPY.servicesFoundHint).toBe("Recommendations that use only these services are marked Ready.");
    expect(COPY.servicesFoundEmpty).toBe(
      "Flow Motion found no outside services in the files it read. Recommendations that need one are marked Needs setup.",
    );
  });

  it("setup filter", () => {
    expect(COPY.setupFilterLabel).toBe("Setup");
    expect(COPY.setupFilterAny).toBe("Any");
    expect(COPY.noFilterMatch).toBe("No recommendations match these filters.");
    expect(COPY.showAllFilters).toBe("Show all");
  });
});
