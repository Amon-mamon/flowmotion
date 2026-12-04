import { MarkerType, Position, type Edge, type Node } from "@xyflow/react";

import { DEFAULT_PLATFORM_STYLE, nodeSize, type PlatformStyle } from "@/features/flows/canvas-style";
import type { EdgeVisual, NodeReplayVisual } from "@/features/flows/replay/machine";
import type { FlowDetail, FlowNodeView } from "@/features/flows/schemas";

/** Replay mode data on a node (OC-23): its run state and the click handler (no inspector). */
export type NodeReplayData = { visual: NodeReplayVisual; onSelect: (nodeKey: string) => void };
/**
 * Replay mode data on an edge (OC-23): its visual, the pulse time in ms, whether
 * the replay is playing (the pulse dot pauses with it), and a play counter that
 * restarts the dot each time the replay (and its timer) starts again (R4b-2).
 */
export type EdgeReplayData = { visual: EdgeVisual; pulseMs: number; playing: boolean; playRun: number };

/**
 * Canvas nodes are typed by platform style (R1); the tile size comes from
 * `nodeSize`. The API lays columns out 220 px and rows 160 px apart. In replay
 * mode (Test tab) node and edge data also carry their replay visual.
 */
export type FlowCanvasNode = Node<{ node: FlowNodeView; replay?: NodeReplayData }, PlatformStyle>;
export type FlowCanvasEdge = Edge<{ replay?: EdgeReplayData }>;

/** React Flow edge type used in replay mode. */
export const REPLAY_EDGE_TYPE = "replayEdge";

const NEUTRAL_NODE: NodeReplayVisual = { state: "neutral", current: false };

export { shortNodeType } from "@/features/flows/node-type";

export const sourceHandleId = (output: number) => `out-${output}`;
export const targetHandleId = (input: number) => `in-${input}`;

/** Vertical offset of handle `index` of `count`, spread evenly over a tile `height` px tall. */
export function handleOffset(index: number, count: number, height: number): number {
  return (height * (index + 1)) / (count + 1);
}

/** Graph order: left to right, then top to bottom (the API's layout), so Tab follows the flow. */
export function inGraphOrder(nodes: readonly FlowNodeView[]): FlowNodeView[] {
  return nodes
    .map((node, index) => ({ node, index }))
    .sort(
      (a, b) =>
        a.node.position.x - b.node.position.x || a.node.position.y - b.node.position.y || a.index - b.index,
    )
    .map((entry) => entry.node);
}

/**
 * Label shown beside output `output` of a node (the n8n style puts it next to
 * the output dot; edges carry no label). Only nodes with more than one output
 * are labelled, with that output's name ("true" / "false", "done" / "loop",
 * the switch case value, "fallback"). An unnamed output ("") has no label.
 */
export function outputLabel(node: Pick<FlowNodeView, "outputs" | "outputLabels">, output: number): string | undefined {
  if (node.outputs <= 1) return undefined;
  const label = node.outputLabels[output];
  return label ? label : undefined;
}

/** React Flow nodes from the DTO: positions come from the API, nothing is editable. */
export function toCanvasNodes(
  flow: Pick<FlowDetail, "nodes">,
  style: PlatformStyle = DEFAULT_PLATFORM_STYLE,
): FlowCanvasNode[] {
  return inGraphOrder(flow.nodes).map((node) => {
    const { width, height } = nodeSize(style, node);
    return {
      id: node.key,
      type: style,
      position: node.position,
      data: { node },
      width,
      height,
      draggable: false,
      connectable: false,
      deletable: false,
      selectable: false,
      // Known handle positions let edges render before the browser measures the nodes.
      handles: [
        ...Array.from({ length: node.inputs }, (_, i) => ({
          id: targetHandleId(i),
          type: "target" as const,
          position: Position.Left,
          x: 0,
          y: handleOffset(i, node.inputs, height),
          width: 1,
          height: 1,
        })),
        ...Array.from({ length: node.outputs }, (_, i) => ({
          id: sourceHandleId(i),
          type: "source" as const,
          position: Position.Right,
          x: width,
          y: handleOffset(i, node.outputs, height),
          width: 1,
          height: 1,
        })),
      ],
    };
  });
}

/**
 * React Flow edges from the DTO. Edges that point at an unknown node or handle
 * are dropped. The n8n style labels outputs beside their dots, so edges carry
 * no label (design.md "Canvas (n8n style)").
 */
export function toCanvasEdges(flow: Pick<FlowDetail, "nodes" | "edges">): FlowCanvasEdge[] {
  const byKey = new Map(flow.nodes.map((node) => [node.key, node]));
  const edges: FlowCanvasEdge[] = [];
  for (const edge of flow.edges) {
    const source = byKey.get(edge.from);
    const target = byKey.get(edge.to);
    if (!source || !target || edge.output >= source.outputs || edge.input >= target.inputs) continue;
    edges.push({
      id: edge.id,
      source: edge.from,
      target: edge.to,
      sourceHandle: sourceHandleId(edge.output),
      targetHandle: targetHandleId(edge.input),
      type: "smoothstep",
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
      focusable: false,
      selectable: false,
      deletable: false,
      reconnectable: false,
    });
  }
  return edges;
}

/** Replay mode nodes: each node's data gets its visual (neutral when the case has no step for it). */
export function withNodeReplay(
  nodes: readonly FlowCanvasNode[],
  visuals: ReadonlyMap<string, NodeReplayVisual>,
  onSelect: (nodeKey: string) => void,
): FlowCanvasNode[] {
  return nodes.map((node) => ({
    ...node,
    data: { ...node.data, replay: { visual: visuals.get(node.id) ?? NEUTRAL_NODE, onSelect } },
  }));
}

/** Replay mode edges: the `replayEdge` type with each edge's visual (neutral when unknown). */
export function withEdgeReplay(
  edges: readonly FlowCanvasEdge[],
  visuals: ReadonlyMap<string, EdgeVisual>,
  pulseMs: number,
  playback: { playing: boolean; playRun: number } = { playing: true, playRun: 0 },
): FlowCanvasEdge[] {
  return edges.map((edge) => ({
    ...edge,
    type: REPLAY_EDGE_TYPE,
    data: {
      ...edge.data,
      replay: { visual: visuals.get(edge.id) ?? "neutral", pulseMs, ...playback },
    },
  }));
}
