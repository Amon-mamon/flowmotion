/**
 * The Phase 4 test engine (docs/testing.md, contract section 11 "Phase 4"
 * P2-P4). One public entry. Runtime-neutral: imported by the generation job
 * (worker), the test route, and tests only.
 */
export { simulate, type SimulateOptions, type SimulationResult } from "./run";
export { buildTestSpec, branchOutputs, BASE_CASE_NAME, type BuildTestSpecOptions } from "./test-spec";
export { buildTestRun, dataPreview, type BuiltTestRun, type TestRunBody } from "./result";
export { createDeadline, SIM_NOW, SIMULATOR_VERSION, type Deadline } from "./version";
