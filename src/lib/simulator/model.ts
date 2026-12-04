import {
  loopBackEdges,
  longestPathDepths,
  normalizeEdges,
  reachableFrom,
  type NormalEdge,
} from "@/lib/flowspec/graph";
import { NODE_TYPE_PREFIX } from "@/lib/n8n-catalog/allowlist";
import { nodeProfile } from "@/lib/n8n-catalog/profiles";
import type { FlowSpec, FlowSpecNode } from "@/schemas/flowspec";

/**
 * The FlowSpec as the simulator sees it: nodes by key and label, normalized
 * edges, loop-back edges, canvas order, and reachability. Built once per run.
 * Pure and runtime-neutral.
 */

/** Short node name (`if`, `slack`, …) from a full type. */
export function shortType(nodeType: string): string {
  return nodeType.startsWith(NODE_TYPE_PREFIX) ? nodeType.slice(NODE_TYPE_PREFIX.length) : nodeType;
}

export const TRIGGER_TYPES: ReadonlySet<string> = new Set(["manualTrigger", "webhook", "scheduleTrigger"]);

/** Nodes whose output is their input, path unchanged (testing.md "Sample data" 1). */
export const PASS_THROUGH: ReadonlySet<string> = new Set([
  "if",
  "filter",
  "switch",
  "sort",
  "limit",
  "removeDuplicates",
  "wait",
  "noOp",
  "merge",
  "splitInBatches",
  "respondToWebhook",
]);

/** Paths of n8n's webhook output (F13, D-91). */
export const WEBHOOK_ROOTS: ReadonlySet<string> = new Set([
  "body",
  "headers",
  "params",
  "query",
  "webhookUrl",
  "executionMode",
]);

export interface FlowModel {
  spec: FlowSpec;
  nodes: FlowSpecNode[];
  byKey: Map<string, FlowSpecNode>;
  byLabel: Map<string, FlowSpecNode>;
  edges: NormalEdge[];
  loopBack: Set<NormalEdge>;
  /** Outgoing edges per node, in FlowSpec order. */
  outgoing: Map<string, NormalEdge[]>;
  /** Incoming edges per node, loop-back edges excluded. */
  incomingForward: Map<string, NormalEdge[]>;
  trigger: FlowSpecNode | undefined;
  /** Node keys in canvas order (column, then row): the step order. */
  order: string[];
  /** 1-based canvas position per key. */
  position: Map<string, number>;
  /** Keys reachable from each key (inclusive). */
  reach: Map<string, Set<string>>;
}

export function buildModel(spec: FlowSpec): FlowModel {
  const nodes = spec.nodes;
  const edges = normalizeEdges(spec.edges);
  const loopBack = loopBackEdges(nodes, edges);
  const outgoing = new Map<string, NormalEdge[]>();
  const incomingForward = new Map<string, NormalEdge[]>();
  for (const edge of edges) {
    const out = outgoing.get(edge.from) ?? [];
    out.push(edge);
    outgoing.set(edge.from, out);
    if (loopBack.has(edge)) continue;
    const incoming = incomingForward.get(edge.to) ?? [];
    incoming.push(edge);
    incomingForward.set(edge.to, incoming);
  }
  // Canvas order: the compiler's layout (column = longest path depth without
  // loop-back edges, row = FlowSpec order within the column).
  const depths = longestPathDepths(
    nodes.map((node) => node.key),
    edges.filter((edge) => !loopBack.has(edge)),
  );
  const order = nodes
    .map((node, index) => ({ key: node.key, column: depths.get(node.key) ?? 0, index }))
    .sort((a, b) => a.column - b.column || a.index - b.index)
    .map((entry) => entry.key);
  const reach = new Map<string, Set<string>>();
  for (const node of nodes) reach.set(node.key, reachableFrom(node.key, edges));
  return {
    spec,
    nodes,
    byKey: new Map(nodes.map((node) => [node.key, node])),
    byLabel: new Map(nodes.map((node) => [node.label, node])),
    edges,
    loopBack,
    outgoing,
    incomingForward,
    trigger: nodes.find((node) => TRIGGER_TYPES.has(shortType(node.nodeType))),
    order,
    position: new Map(order.map((key, index) => [key, index + 1])),
    reach,
  };
}

/** Output labels of a node from its profile ("" when unnamed). */
export function outputLabels(node: FlowSpecNode): string[] {
  const profile = nodeProfile(node.nodeType);
  if (profile === undefined) return [];
  const parsed = profile.paramsSchema.safeParse(node.params);
  return parsed.success ? profile.outputLabels(parsed.data) : [];
}

/** The node's params parsed by its profile schema, or null. */
export function parsedParams<T>(node: FlowSpecNode): T | null {
  const profile = nodeProfile(node.nodeType);
  if (profile === undefined) return null;
  const parsed = profile.paramsSchema.safeParse(node.params);
  return parsed.success ? (parsed.data as T) : null;
}

/** True when `node` is a tier-2 (service) node. */
export function isTier2(node: FlowSpecNode): boolean {
  return nodeProfile(node.nodeType)?.tier === 2;
}
