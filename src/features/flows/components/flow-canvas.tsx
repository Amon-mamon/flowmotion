"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  type EdgeTypes,
  type NodeTypes,
  type ReactFlowInstance,
} from "@xyflow/react";
import { useEffect, useMemo, useRef } from "react";

import { DEFAULT_PLATFORM_STYLE, type PlatformStyle } from "@/features/flows/canvas-style";
import { N8nNode } from "@/features/flows/components/n8n-node";
import { ReplayEdge } from "@/features/flows/components/replay-edge";
import { FLOW_COPY } from "@/features/flows/copy";
import {
  REPLAY_EDGE_TYPE,
  toCanvasEdges,
  toCanvasNodes,
  withEdgeReplay,
  withNodeReplay,
  type FlowCanvasEdge,
  type FlowCanvasNode,
} from "@/features/flows/graph";
import type { EdgeVisual, NodeReplayVisual } from "@/features/flows/replay/machine";
import type { FlowDetail } from "@/features/flows/schemas";
import { useFlowCanvasStore } from "@/stores/flow-canvas";

/** React Flow node types per platform style (R1); a new style adds one entry. */
const NODE_TYPES: Readonly<Record<PlatformStyle, NodeTypes>> = {
  n8n: { n8n: N8nNode },
};

const EDGE_TYPES: EdgeTypes = { [REPLAY_EDGE_TYPE]: ReplayEdge };

/** Replay mode (Test tab, OC-23): visuals per node and edge, node clicks go to `onSelect`. */
export type FlowCanvasReplay = {
  nodeVisuals: ReadonlyMap<string, NodeReplayVisual>;
  edgeVisuals: ReadonlyMap<string, EdgeVisual>;
  pulseMs: number;
  /** False while paused (button or hidden tab): the pulse dot pauses too. Default true. */
  playing?: boolean;
  /** Bumped each time the replay starts playing again: the pulse dot restarts with the timer. */
  playRun?: number;
  onSelect: (nodeKey: string) => void;
  /** Node the canvas keeps in view: centred when its tile is outside the viewport. */
  followKey: string | null;
};

const FIT_VIEW = { padding: 0.2, maxZoom: 1 } as const;

/** 300 ms per design.md; instant when the user asked for reduced motion. */
function centerDuration(): number {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 300;
}

/**
 * Read-only React Flow canvas (design.md "Canvas (n8n style)"): pan, zoom, and
 * select only. Colours come from the `--xy-*` variables set in globals.css.
 * When the selected node changes (a node or a "How this automation works"
 * row), the canvas centers on it at the current zoom, using the node's size.
 *
 * With `replay` (Test tab) nodes and edges carry their replay visual, edges
 * use the replay edge, a node click or Enter calls `replay.onSelect` (never the
 * inspector store), and the canvas centres `followKey` when it is out of view.
 * Without it the canvas is the static Overview canvas.
 */
export function FlowCanvas({
  flow,
  style = DEFAULT_PLATFORM_STYLE,
  replay,
}: {
  flow: Pick<FlowDetail, "nodes" | "edges">;
  style?: PlatformStyle;
  replay?: FlowCanvasReplay;
}) {
  const baseNodes = useMemo(() => toCanvasNodes(flow, style), [flow, style]);
  const baseEdges = useMemo(() => toCanvasEdges(flow), [flow]);
  const nodeVisuals = replay?.nodeVisuals;
  const edgeVisuals = replay?.edgeVisuals;
  const onSelect = replay?.onSelect;
  const pulseMs = replay?.pulseMs ?? 0;
  const playing = replay?.playing ?? true;
  const playRun = replay?.playRun ?? 0;
  const nodes = useMemo(
    () =>
      nodeVisuals === undefined || onSelect === undefined
        ? baseNodes
        : withNodeReplay(baseNodes, nodeVisuals, onSelect),
    [baseNodes, nodeVisuals, onSelect],
  );
  const edges = useMemo(
    () =>
      edgeVisuals === undefined
        ? baseEdges
        : withEdgeReplay(baseEdges, edgeVisuals, pulseMs, { playing, playRun }),
    [baseEdges, edgeVisuals, pulseMs, playing, playRun],
  );
  const replayMode = replay !== undefined;
  const followKey = replay?.followKey ?? null;
  const selectNode = useFlowCanvasStore((state) => state.selectNode);
  const selectedNodeKey = useFlowCanvasStore((state) => state.selectedNodeKey);
  const instance = useRef<ReactFlowInstance<FlowCanvasNode, FlowCanvasEdge> | null>(null);
  const container = useRef<HTMLElement | null>(null);

  // Replay: keep the current step in view (only when its tile is outside the visible canvas).
  useEffect(() => {
    const canvas = instance.current;
    const box = container.current;
    if (!replayMode || canvas === null || box === null || followKey === null) return;
    const node = baseNodes.find((entry) => entry.id === followKey);
    if (node === undefined) return;
    const { x, y, zoom } = canvas.getViewport();
    const width = node.width ?? 0;
    const height = node.height ?? 0;
    const left = node.position.x * zoom + x;
    const top = node.position.y * zoom + y;
    const inside =
      left >= 0 && top >= 0 && left + width * zoom <= box.clientWidth && top + height * zoom <= box.clientHeight;
    if (inside) return;
    canvas.setCenter(node.position.x + width / 2, node.position.y + height / 2, {
      zoom,
      duration: centerDuration(),
    });
  }, [replayMode, followKey, baseNodes]);

  useEffect(() => {
    const canvas = instance.current;
    if (replayMode || canvas === null || selectedNodeKey === null) return;
    const node = baseNodes.find((entry) => entry.id === selectedNodeKey);
    if (node === undefined) return;
    canvas.setCenter(node.position.x + (node.width ?? 0) / 2, node.position.y + (node.height ?? 0) / 2, {
      zoom: canvas.getZoom(),
      duration: centerDuration(),
    });
  }, [replayMode, selectedNodeKey, baseNodes]);

  return (
    <section
      ref={container}
      aria-label="Flow canvas"
      className="h-[28rem] min-w-0 overflow-hidden rounded-xl border border-border bg-background lg:h-[36rem]"
    >
      <ReactFlow
        className="fm-canvas"
        colorMode="dark"
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES[style]}
        edgeTypes={EDGE_TYPES}
        onInit={(canvas) => {
          instance.current = canvas;
        }}
        // React Flow only enables pointer events on node wrappers when a node handler exists.
        onNodeClick={(_event, node) => (onSelect === undefined ? selectNode(node.id) : onSelect(node.id))}
        defaultMarkerColor="var(--primary)"
        fitView
        fitViewOptions={FIT_VIEW}
        minZoom={0.2}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        edgesReconnectable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        panActivationKeyCode={null}
        zoomOnScroll={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
        aria-label={replayMode ? FLOW_COPY.canvasReplayLabel : FLOW_COPY.canvasLabel}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </section>
  );
}
