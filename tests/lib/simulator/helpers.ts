import { compileFlow } from "@/lib/compiler";
import { checkFlowSpec } from "@/lib/flowspec";
import { buildTestRun, buildTestSpec, simulate } from "@/lib/simulator";
import type { FlowSpec, FlowSpecDraft } from "@/schemas/flowspec";
import type { PayloadField, TestRun } from "@/schemas/test-run";

/** Test helpers for the simulator (Phase 4 B9). */

type DraftNode = FlowSpecDraft["nodes"][number];
type DraftEdge = FlowSpecDraft["edges"][number];

export const T = (name: string): string => `n8n-nodes-base.${name}`;

export function node(key: string, type: string, params: Record<string, unknown>, label?: string): DraftNode {
  return {
    key,
    nodeType: T(type) as DraftNode["nodeType"],
    label: label ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " "),
    params: params as DraftNode["params"],
  };
}

export const MANUAL = (): DraftNode => node("start", "manualTrigger", {}, "Start");
export const WEBHOOK = (respond: "immediately" | "respondNode" = "immediately"): DraftNode =>
  node("hook", "webhook", { path: "orders", method: "POST", respond }, "Webhook");

/** A checked FlowSpec, or a thrown error naming the failed rules. */
export function spec(nodes: DraftNode[], edges: DraftEdge[]): FlowSpec {
  const result = checkFlowSpec({
    version: 1,
    name: "Simulated flow",
    description: "A flow used by the simulator tests.",
    nodes,
    edges,
  }, null);
  if (!result.ok) throw new Error(`FlowSpec fails ${JSON.stringify(result.errors)}`);
  return result.spec;
}

/** A linear chain: edges a → b → c … */
export function chain(...keys: string[]): DraftEdge[] {
  return keys.slice(1).map((key, index) => ({ from: keys[index]!, to: key }));
}

/** buildTestSpec → simulate → buildTestRun, as the route and the job do. */
export function runFlow(flow: FlowSpec, payloadFields: PayloadField[] = []): TestRun {
  const testSpec = buildTestSpec(flow, payloadFields);
  const result = simulate(flow, testSpec);
  const { checklist } = compileFlow(flow);
  const { run } = buildTestRun({ spec: flow, testSpec, result, checklist, source: "user" });
  return { ...run, id: "00000000-0000-4000-8000-000000000001", createdAt: "2026-12-04T10:00:00.000Z" };
}

export function stepOf(run: TestRun, key: string, caseIndex = 0) {
  const step = run.cases[caseIndex]?.steps.find((item) => item.nodeKey === key);
  if (step === undefined) throw new Error(`no step ${key}`);
  return step;
}

export function outputJson(run: TestRun, key: string, caseIndex = 0): unknown {
  const output = stepOf(run, key, caseIndex).output;
  return output === null || output.text === "" ? null : JSON.parse(output.text);
}

/** Runs one hand-written case (no builder): the engine and the DTO only. */
export function runCase(
  flow: FlowSpec,
  trigger: Record<string, unknown>,
  mocks: Record<string, Record<string, unknown>[]> = {},
  payloadFields: PayloadField[] = [],
): TestRun {
  const testSpec = {
    version: 1 as const,
    payloadFields,
    cases: [{ id: "case-1", name: "Sample run", target: null, trigger, mocks }],
  } as unknown as Parameters<typeof simulate>[1];
  const result = simulate(flow, testSpec);
  const { checklist } = compileFlow(flow);
  const { run } = buildTestRun({ spec: flow, testSpec, result, checklist, source: "user" });
  return { ...run, id: "00000000-0000-4000-8000-000000000001", createdAt: "2026-12-04T10:00:00.000Z" };
}

/** Every item json of a step's output preview is only the first item; this reads the whole first-output list. */
export function outputItems(flow: FlowSpec, trigger: Record<string, unknown>, key: string, mocks: Record<string, Record<string, unknown>[]> = {}) {
  const testSpec = {
    version: 1 as const,
    payloadFields: [],
    cases: [{ id: "case-1", name: "Sample run", target: null, trigger, mocks }],
  } as unknown as Parameters<typeof simulate>[1];
  const result = simulate(flow, testSpec);
  return result.cases[0]?.steps.get(key);
}
