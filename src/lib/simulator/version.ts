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
