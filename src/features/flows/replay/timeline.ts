import type { FlowDetail } from "@/features/flows/schemas";
import type { TestCaseResult, TestStepResult } from "@/schemas/test-run";

/**
 * Replay timeline (contract section 11 "Phase 4b" R3, D-113, D-114). Pure and
 * deterministic: turns one stored test case into beats on the canvas. No clock.
 */

/** When an undecided `not_reached` node fades or an edge dims: a beat index, or the end (`done`). */
export type ReplayMoment = number | "end";

/** Output indexes a reached step sent items to, or `"unknown"` (a label missing or not unique, D-114). */
export type OutputsTaken = readonly number[] | "unknown";

export type ReplayBeat = {
  /** Index in `beats`. */
  index: number;
  nodeKey: string;
  step: TestStepResult;
  outputsTaken: OutputsTaken;
  /** Edges this beat sends items along (the pulse). */
  takenEdgeIds: readonly string[];
  /** Edges that dim at this beat. */
  dimmedEdgeIds: readonly string[];
  /** `not_reached` nodes that fade at this beat. */
  fadedNodeKeys: readonly string[];
};

export type ReplayTimeline = {
  beats: readonly ReplayBeat[];
  /** Beat index of each reached canvas node. */
  beatOf: ReadonlyMap<string, number>;
  /** Steps of the case keyed by canvas node (reached and not reached). */
  stepOf: ReadonlyMap<string, TestStepResult>;
  /** Taken edge id → the beat it belongs to (its source's beat). */
  edgeTakenAt: ReadonlyMap<string, number>;
  /** Dimmed edge id → the moment it dims. */
  edgeDimmedAt: ReadonlyMap<string, ReplayMoment>;
  /** `not_reached` node key → the moment it fades. */
  nodeFadesAt: ReadonlyMap<string, ReplayMoment>;
};

type FlowShape = Pick<FlowDetail, "nodes" | "edges">;
type CanvasNode = FlowShape["nodes"][number];

/** R3 "Outputs taken". */
export function outputsTaken(node: CanvasNode, step: TestStepResult): OutputsTaken {
  if (node.outputs <= 1) return step.itemsOut > 0 ? [0] : [];
  const taken: number[] = [];
  for (const label of step.branchesTaken) {
    const indexes = node.outputLabels.flatMap((candidate, index) => (candidate === label ? [index] : []));
    const only = indexes.length === 1 ? indexes[0] : undefined;
    if (only === undefined) return "unknown";
    if (!taken.includes(only)) taken.push(only);
  }
  return taken.sort((a, b) => a - b);
}

export function buildReplayTimeline(flow: FlowShape, testCase: TestCaseResult): ReplayTimeline {
  const nodeByKey = new Map<string, CanvasNode>();
  for (const node of flow.nodes) nodeByKey.set(node.key, node);

  const stepOf = new Map<string, TestStepResult>();
  for (const step of testCase.steps) {
    if (nodeByKey.has(step.nodeKey) && !stepOf.has(step.nodeKey)) stepOf.set(step.nodeKey, step);
  }

  // Beats: reached canvas steps by position (Array.prototype.sort is stable).
  const reached = [...stepOf.values()]
    .filter((step) => step.status !== "not_reached")
    .sort((a, b) => a.position - b.position);
  const beatOf = new Map<string, number>();
  reached.forEach((step, index) => beatOf.set(step.nodeKey, index));

  const outputsOf = new Map<string, OutputsTaken>();
  for (const step of reached) {
    const node = nodeByKey.get(step.nodeKey);
    if (node !== undefined) outputsOf.set(step.nodeKey, outputsTaken(node, step));
  }

  const edgeTakenAt = new Map<string, number>();
  const edgeDimmedAt = new Map<string, ReplayMoment>();
  const nodeFadesAt = new Map<string, ReplayMoment>();

  // Edges leaving a reached source: taken or dimmed at the source's beat.
  for (const edge of flow.edges) {
    const sourceBeat = beatOf.get(edge.from);
    if (sourceBeat === undefined) continue;
    const outputs = outputsOf.get(edge.from) ?? [];
    const targetReached = beatOf.has(edge.to);
    const taken = targetReached && (outputs === "unknown" || outputs.includes(edge.output));
    if (taken) edgeTakenAt.set(edge.id, sourceBeat);
    else edgeDimmedAt.set(edge.id, sourceBeat);
  }

  // Fading: repeat in position order until nothing changes.
  const notReached = [...stepOf.values()]
    .filter((step) => step.status === "not_reached")
    .sort((a, b) => a.position - b.position);
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of notReached) {
      if (nodeFadesAt.has(step.nodeKey)) continue;
      const incoming = flow.edges.filter((edge) => edge.to === step.nodeKey);
      if (incoming.length === 0) continue;
      let fadeBeat = -1;
      let decided = true;
      for (const edge of incoming) {
        const dim = edgeDimmedAt.get(edge.id);
        if (typeof dim !== "number") {
          decided = false;
          break;
        }
        fadeBeat = Math.max(fadeBeat, dim);
      }
      if (!decided) continue;
      nodeFadesAt.set(step.nodeKey, fadeBeat);
      for (const edge of flow.edges) {
        if (edge.from === step.nodeKey && !edgeDimmedAt.has(edge.id)) edgeDimmedAt.set(edge.id, fadeBeat);
      }
      changed = true;
    }
  }

  // Still undecided: fade / dim at the end.
  for (const step of notReached) {
    if (!nodeFadesAt.has(step.nodeKey)) nodeFadesAt.set(step.nodeKey, "end");
  }
  for (const edge of flow.edges) {
    if (!edgeTakenAt.has(edge.id) && !edgeDimmedAt.has(edge.id)) edgeDimmedAt.set(edge.id, "end");
  }

  const beats: ReplayBeat[] = reached.map((step, index) => ({
    index,
    nodeKey: step.nodeKey,
    step,
    outputsTaken: outputsOf.get(step.nodeKey) ?? [],
    takenEdgeIds: flow.edges.filter((edge) => edgeTakenAt.get(edge.id) === index).map((edge) => edge.id),
    dimmedEdgeIds: flow.edges.filter((edge) => edgeDimmedAt.get(edge.id) === index).map((edge) => edge.id),
    fadedNodeKeys: notReached.filter((s) => nodeFadesAt.get(s.nodeKey) === index).map((s) => s.nodeKey),
  }));

  return { beats, beatOf, stepOf, edgeTakenAt, edgeDimmedAt, nodeFadesAt };
}
