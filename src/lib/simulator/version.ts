/**
 * Simulator version and fixed clock (docs/testing.md, contract section 11
 * "Phase 4" P2). `SIMULATOR_VERSION` is stored with every test run; bump it
 * when simulated behaviour changes. The simulator never reads a real clock:
 * every "now" is `SIM_NOW`.
 */
export const SIMULATOR_VERSION = "1";
export const SIM_NOW = "2026-01-15T09:00:00.000Z";

/** Limits (testing.md "Limits"). */
export const MAX_ITEMS_PER_CONNECTION = 1000;
export const MAX_LOOP_ROUNDS = 50;
export const MAX_NODE_RUNS_PER_CASE = 20_000;
export const MAX_RUN_MS = 5000;
export const MAX_ITEM_BYTES_PER_CASE = 2 * 1024 * 1024;
/** One evaluated text (a `{{ … }}` join) is at most 64 K characters (S4-2). */
export const MAX_EXPRESSION_TEXT = 64 * 1024;
/**
 * Characters past a display cut that are still scanned for secrets before the
 * cut (S4-3), so a secret straddling the cut is redacted, not shown in part.
 */
export const REDACT_LOOKAHEAD = 4096;

/** A run limit was reached: the run ends with `error: "limit"`. */
export class SimulationLimitError extends Error {
  constructor() {
    super("simulation limit");
    this.name = "SimulationLimitError";
  }
}

/**
 * One wall-clock budget shared by everything a request or job step does with
 * the simulator: the TestSpec builder's internal runs and the final run
 * (S4-1). Once spent it stays spent.
 */
export interface Deadline {
  expired(): boolean;
}

export function createDeadline(clock: () => number, ms: number = MAX_RUN_MS): Deadline {
  const start = clock();
  let spent = false;
  return {
    expired() {
      if (!spent && clock() - start > ms) spent = true;
      return spent;
    },
  };
}
