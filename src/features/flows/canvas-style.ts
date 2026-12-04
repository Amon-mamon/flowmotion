import type { FlowNodeView } from "@/features/flows/schemas";

/**
 * Platform styles for the flow canvas (contract section 11 "Phase 4b" R1,
 * D-111). n8n is the only style now; Make and Zapier styles plug in later with
 * one entry here, one node component, and one `nodeSize` case.
 */
export const PLATFORM_STYLES = ["n8n"] as const;
export type PlatformStyle = (typeof PLATFORM_STYLES)[number];
export const DEFAULT_PLATFORM_STYLE: PlatformStyle = "n8n";

export type NodeSize = { width: number; height: number };

/** n8n tile: 64 px wide, `max(64, 16 × max(inputs, outputs) + 16)` px tall. */
export function nodeSize(style: PlatformStyle, node: Pick<FlowNodeView, "inputs" | "outputs">): NodeSize {
  switch (style) {
    case "n8n":
      return { width: 64, height: Math.max(64, 16 * Math.max(node.inputs, node.outputs) + 16) };
  }
}
