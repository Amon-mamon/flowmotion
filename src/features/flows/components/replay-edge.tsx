"use client";

import { BaseEdge, getSmoothStepPath, type EdgeProps } from "@xyflow/react";
import type { CSSProperties } from "react";

import type { FlowCanvasEdge } from "@/features/flows/graph";
import type { EdgeVisual } from "@/features/flows/replay/machine";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

/**
 * Replay edge (design.md "Test replay", edge states): the same smooth-step path
 * as the static canvas, styled by its replay visual. During `pulse` an 8 px
 * accent dot travels from source to target over `pulseMs` (CSS `offset-path`,
 * ease-in-out); never under reduced motion. It pauses with the replay (button
 * or hidden tab) and restarts from the source on Play, as the timer does. Taken: accent 2 px. Dimmed
 * (untaken branch or leaving a faded node): border colour, dashed 4 4, 50 %.
 */

const EDGE_STYLE: Readonly<Record<EdgeVisual, CSSProperties | undefined>> = {
  neutral: undefined,
  waiting: { stroke: "var(--fm-border-hover)", strokeWidth: 1.5 },
  pulse: { stroke: "var(--fm-accent)", strokeWidth: 2 },
  taken: { stroke: "var(--fm-accent)", strokeWidth: 2 },
  dimmed: { stroke: "var(--fm-border)", strokeWidth: 1.5, strokeDasharray: "4 4", opacity: 0.5 },
};

export function ReplayEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<FlowCanvasEdge>) {
  const reducedMotion = usePrefersReducedMotion();
  const [path] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const visual: EdgeVisual = data?.replay?.visual ?? "neutral";
  const pulseMs = data?.replay?.pulseMs ?? 0;
  const playing = data?.replay?.playing ?? true;
  const playRun = data?.replay?.playRun ?? 0;
  const showDot = visual === "pulse" && !reducedMotion && pulseMs > 0;

  return (
    <g data-edge-visual={visual} data-edge-id={id}>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={EDGE_STYLE[visual]} />
      {showDot ? (
        <circle
          // A new play restarts the travel timer, so the dot restarts from the source too (R4b-2).
          key={playRun}
          r={4}
          aria-hidden="true"
          data-replay-dot="true"
          data-paused={playing ? undefined : "true"}
          className="fm-replay-dot"
          style={{
            // The path is numbers and SVG commands from getSmoothStepPath, never flow text.
            offsetPath: `path("${path}")`,
            animationDuration: `${pulseMs}ms`,
            animationPlayState: playing ? "running" : "paused",
          }}
        />
      ) : null}
    </g>
  );
}
