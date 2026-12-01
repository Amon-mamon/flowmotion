"use client";

import { EdgeTube } from "@/features/marketing/three/edge-tube";
import { GRAPH_EDGES, GRAPH_NODES } from "@/features/marketing/three/layout";
import { DarkNodes, TriggerNode } from "@/features/marketing/three/node-mesh";
import { Pulses } from "@/features/marketing/three/pulses";
import { useQuality } from "@/features/marketing/three/quality";

const TRIGGER = GRAPH_NODES.find((n) => n.kind === "trigger")!;
const STEPS = GRAPH_NODES.filter((n) => n.kind === "step").map((n) => n.position);

/** The five-node hero flow (design.md "Landing 3D redesign" item 3). */
export function FlowGraph() {
  const { pulses } = useQuality();
  return (
    <>
      <TriggerNode position={TRIGGER.position} />
      <DarkNodes positions={STEPS} />
      {GRAPH_EDGES.map((_, i) => (
        <EdgeTube key={i} edgeIndex={i} />
      ))}
      {pulses ? <Pulses /> : null}
    </>
  );
}
