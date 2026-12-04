import { describe, expect, it } from "vitest";

import { readyEdges, readyFlow, readyNodes } from "@/features/flows/fixtures";
import {
  handleOffset,
  inGraphOrder,
  outputLabel,
  shortNodeType,
  toCanvasEdges,
  toCanvasNodes,
  withEdgeReplay,
  withNodeReplay,
} from "@/features/flows/graph";
import type { FlowNodeView } from "@/features/flows/schemas";

const node = (overrides: Partial<FlowNodeView>): FlowNodeView => ({ ...readyNodes[1]!, ...overrides });

describe("flow graph mapping", () => {
  it("short type name is the part after the last dot", () => {
    expect(shortNodeType("n8n-nodes-base.slack")).toBe("slack");
    expect(shortNodeType("slack")).toBe("slack");
  });

  it("nodes keep the API positions, are read-only, and follow graph order", () => {
    const shuffled = [...readyNodes].reverse();
    expect(inGraphOrder(shuffled).map((n) => n.key)).toEqual(readyNodes.map((n) => n.key));
    const nodes = toCanvasNodes({ nodes: shuffled });
    expect(nodes.map((n) => n.id)).toEqual(readyNodes.map((n) => n.key));
    for (const canvasNode of nodes) {
      const source = readyNodes.find((n) => n.key === canvasNode.id)!;
      expect(canvasNode.position).toEqual(source.position);
      expect(canvasNode).toMatchObject({ type: "n8n", draggable: false, connectable: false, deletable: false });
      expect(canvasNode.handles).toHaveLength(source.inputs + source.outputs);
    }
  });

  it("sizes nodes with nodeSize and spreads handles over the tile height", () => {
    const sw = node({ key: "sw", outputs: 4, outputLabels: ["a", "b", "c", "fallback"] });
    const [canvasNode] = toCanvasNodes({ nodes: [sw] });
    expect(canvasNode).toMatchObject({ width: 64, height: 80 });
    const outputs = canvasNode!.handles!.filter((handle) => handle.type === "source");
    expect(outputs.map((handle) => [handle.x, handle.y])).toEqual([
      [64, 16],
      [64, 32],
      [64, 48],
      [64, 64],
    ]);
    expect(handleOffset(0, 1, 64)).toBe(32);
  });

  it("edges carry no label in the n8n style", () => {
    for (const edge of toCanvasEdges(readyFlow)) expect(edge.label).toBeUndefined();
  });

  it("output labels: only on multi-output nodes, none for an unnamed output", () => {
    const loop = node({ outputs: 2, outputLabels: ["done", "loop"] });
    expect(outputLabel(loop, 0)).toBe("done");
    expect(outputLabel(loop, 1)).toBe("loop");
    const sw = node({ outputs: 3, outputLabels: ["paid", "refunded", "fallback"] });
    expect([0, 1, 2].map((i) => outputLabel(sw, i))).toEqual(["paid", "refunded", "fallback"]);
    expect(outputLabel(node({ outputs: 2, outputLabels: ["", ""] }), 0)).toBeUndefined();
    expect(outputLabel(node({ outputs: 1, outputLabels: ["true"] }), 0)).toBeUndefined();
    expect(outputLabel(node({ outputs: 2, outputLabels: ["true"] }), 1)).toBeUndefined();
  });

  it("connects each edge to its output and input handle, with an arrowhead, and drops broken edges", () => {
    const edges = toCanvasEdges(readyFlow);
    expect(edges).toHaveLength(readyEdges.length);
    const intoMerge = edges.find((edge) => edge.id === "fetch_order:0->join:1")!;
    expect(intoMerge).toMatchObject({ source: "fetch_order", target: "join", sourceHandle: "out-0", targetHandle: "in-1" });
    expect(intoMerge.markerEnd).toMatchObject({ type: "arrowclosed" });

    const broken = toCanvasEdges({
      nodes: readyNodes,
      edges: [
        { id: "x", from: "missing", to: "join", output: 0, input: 0 },
        { id: "y", from: "is_paid", to: "join", output: 5, input: 0 },
        { id: "z", from: "is_paid", to: "join", output: 0, input: 9 },
      ],
    });
    expect(broken).toEqual([]);
  });
});

describe("replay mode mapping (OC-23)", () => {
  it("node data carries its visual and onSelect; unknown nodes are neutral", () => {
    const onSelect = () => {};
    const visuals = new Map([["is_paid", { state: "running" as const, current: true }]]);
    const nodes = withNodeReplay(toCanvasNodes(readyFlow), visuals, onSelect);
    const isPaid = nodes.find((n) => n.id === "is_paid")!;
    expect(isPaid.data.replay).toEqual({ visual: { state: "running", current: true }, onSelect });
    const other = nodes.find((n) => n.id === "order_webhook")!;
    expect(other.data.replay?.visual).toEqual({ state: "neutral", current: false });
    expect(other.data.node.key).toBe("order_webhook");
  });

  it("edges use the replayEdge type with their visual and the pulse time", () => {
    const first = readyEdges[0]!;
    const edges = withEdgeReplay(toCanvasEdges(readyFlow), new Map([[first.id, "pulse" as const]]), 500);
    expect(edges.every((edge) => edge.type === "replayEdge")).toBe(true);
    expect(edges.find((edge) => edge.id === first.id)!.data?.replay).toEqual({
      visual: "pulse",
      pulseMs: 500,
      playing: true,
      playRun: 0,
    });
    expect(edges.find((edge) => edge.id !== first.id)!.data?.replay?.visual).toBe("neutral");
    const paused = withEdgeReplay(toCanvasEdges(readyFlow), new Map([[first.id, "pulse" as const]]), 500, {
      playing: false,
      playRun: 3,
    });
    expect(paused.find((edge) => edge.id === first.id)!.data?.replay).toMatchObject({ playing: false, playRun: 3 });
    // The static mapping is unchanged.
    expect(toCanvasEdges(readyFlow).every((edge) => edge.type === "smoothstep")).toBe(true);
  });
});
