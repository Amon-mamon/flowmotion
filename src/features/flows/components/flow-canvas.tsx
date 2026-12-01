"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  type NodeTypes,
  type ReactFlowInstance,
} from "@xyflow/react";
import { useEffect, useMemo, useRef } from "react";

import { FlowNodeCard } from "@/features/flows/components/flow-node-card";
import {
  NODE_HEIGHT,
  NODE_WIDTH,
  toCanvasEdges,
  toCanvasNodes,
  type FlowCanvasEdge,
  type FlowCanvasNode,
} from "@/features/flows/graph";
import type { FlowDetail } from "@/features/flows/schemas";
import { useFlowCanvasStore } from "@/stores/flow-canvas";

const nodeTypes: NodeTypes = { flowNode: FlowNodeCard };

const FIT_VIEW = { padding: 0.2, maxZoom: 1 } as const;

/** 300 ms per design.md; instant when the user asked for reduced motion. */
function centerDuration(): number {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 300;
}

/**
 * Read-only React Flow canvas (design.md "Canvas"): pan, zoom, and select
 * only. Colours come from the `--xy-*` variables set in globals.css. When the
 * selected node changes (a node card or a "How this automation works" row),
 * the canvas centers on it at the current zoom.
 */
export function FlowCanvas({ flow }: { flow: Pick<FlowDetail, "nodes" | "edges"> }) {
  const nodes = useMemo(() => toCanvasNodes(flow), [flow]);
  const edges = useMemo(() => toCanvasEdges(flow), [flow]);
  const selectNode = useFlowCanvasStore((state) => state.selectNode);
  const selectedNodeKey = useFlowCanvasStore((state) => state.selectedNodeKey);
  const instance = useRef<ReactFlowInstance<FlowCanvasNode, FlowCanvasEdge> | null>(null);

  useEffect(() => {
    const canvas = instance.current;
    if (canvas === null || selectedNodeKey === null) return;
    const node = nodes.find((entry) => entry.id === selectedNodeKey);
    if (node === undefined) return;
    canvas.setCenter(node.position.x + NODE_WIDTH / 2, node.position.y + NODE_HEIGHT / 2, {
      zoom: canvas.getZoom(),
      duration: centerDuration(),
    });
  }, [selectedNodeKey, nodes]);

  return (
    <section
      aria-label="Flow canvas"
      className="h-[28rem] min-w-0 overflow-hidden rounded-xl border border-border bg-background lg:h-[36rem]"
    >
      <ReactFlow
        className="fm-canvas"
        colorMode="dark"
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={(canvas) => {
          instance.current = canvas;
        }}
        // React Flow only enables pointer events on node wrappers when a node handler exists.
        onNodeClick={(_event, node) => selectNode(node.id)}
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
        aria-label="Flow diagram. Use Tab to move between nodes and Enter to open a node."
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </section>
  );
}
