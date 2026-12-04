import { describe, expect, it } from "vitest";

import { buildTestSpec, simulate } from "@/lib/simulator";

import { loadSpec, SPEC_NAMES } from "../flow/helpers";
import { runFlow } from "./helpers";

/** Every conformance spec builds a TestSpec and simulates without an internal error, deterministically (B9). */
describe("simulator over the conformance set", () => {
  it.each(SPEC_NAMES)("%s", (name) => {
    const flow = loadSpec(name);
    const testSpec = buildTestSpec(flow, []);
    const first = simulate(flow, testSpec);
    expect(first.error).not.toBe("internal");
    expect(simulate(flow, testSpec)).toEqual(first);
    expect(buildTestSpec(flow, [])).toEqual(testSpec);
    const run = runFlow(flow);
    expect(run.error).toBeNull();
  });
});
