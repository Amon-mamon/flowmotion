import { render } from "@testing-library/react";
import { Position, type EdgeProps } from "@xyflow/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReplayEdge } from "@/features/flows/components/replay-edge";
import type { FlowCanvasEdge } from "@/features/flows/graph";
import type { EdgeVisual } from "@/features/flows/replay/machine";

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduce : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderEdge(
  visual: EdgeVisual | undefined,
  pulseMs = 500,
  playback: { playing: boolean; playRun: number } = { playing: true, playRun: 0 },
) {
  const props = {
    id: "e1",
    source: "a",
    target: "b",
    sourceX: 0,
    sourceY: 32,
    targetX: 220,
    targetY: 32,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    markerEnd: "url(#arrow)",
    data: visual === undefined ? {} : { replay: { visual, pulseMs, ...playback } },
  } as unknown as EdgeProps<FlowCanvasEdge>;
  const { container } = render(
    <svg>
      <ReplayEdge {...props} />
    </svg>,
  );
  const group = container.querySelector("[data-edge-visual]") as SVGGElement;
  const path = container.querySelector("path.react-flow__edge-path") as SVGPathElement;
  return { group, path, dot: container.querySelector("[data-replay-dot]") };
}

describe("ReplayEdge (design.md Test replay, edge states)", () => {
  it("pulse turns the edge accent 2 px and renders the moving dot over the pulse time", () => {
    stubReducedMotion(false);
    const { group, path, dot } = renderEdge("pulse", 250);
    expect(group).toHaveAttribute("data-edge-visual", "pulse");
    expect(path.style.stroke).toBe("var(--fm-accent)");
    expect(path.style.strokeWidth).toBe("2");
    expect(dot).not.toBeNull();
    expect(dot).toHaveAttribute("aria-hidden", "true");
    expect(dot).toHaveClass("fm-replay-dot");
    expect((dot as SVGElement).style.animationDuration).toBe("250ms");
    expect(path.getAttribute("d")).toMatch(/^M/);
  });

  it("R4b-2: the dot pauses with the replay and runs while playing", () => {
    stubReducedMotion(false);
    const playing = renderEdge("pulse", 500).dot as SVGElement;
    expect(playing.style.animationPlayState).toBe("running");
    expect(playing).not.toHaveAttribute("data-paused");
    const paused = renderEdge("pulse", 500, { playing: false, playRun: 1 }).dot as SVGElement;
    expect(paused.style.animationPlayState).toBe("paused");
    expect(paused).toHaveAttribute("data-paused", "true");
  });

  it("R4b-2: a new play restarts the dot from the source (new element)", () => {
    stubReducedMotion(false);
    const base = {
      id: "e1",
      source: "a",
      target: "b",
      sourceX: 0,
      sourceY: 32,
      targetX: 220,
      targetY: 32,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    };
    const propsOf = (playing: boolean, playRun: number) =>
      ({ ...base, data: { replay: { visual: "pulse", pulseMs: 500, playing, playRun } } }) as unknown as EdgeProps<FlowCanvasEdge>;
    const { container, rerender } = render(
      <svg>
        <ReplayEdge {...propsOf(true, 1)} />
      </svg>,
    );
    const first = container.querySelector("[data-replay-dot]");
    rerender(
      <svg>
        <ReplayEdge {...propsOf(false, 1)} />
      </svg>,
    );
    expect(container.querySelector("[data-replay-dot]")).toBe(first);
    rerender(
      <svg>
        <ReplayEdge {...propsOf(true, 2)} />
      </svg>,
    );
    const restarted = container.querySelector("[data-replay-dot]");
    expect(restarted).not.toBeNull();
    expect(restarted).not.toBe(first);
  });

  it("never renders the dot under reduced motion", () => {
    stubReducedMotion(true);
    const { group, dot } = renderEdge("pulse");
    expect(group).toHaveAttribute("data-edge-visual", "pulse");
    expect(dot).toBeNull();
  });

  it.each(["waiting", "taken", "dimmed", "neutral"] as const)("%s renders no dot", (visual) => {
    stubReducedMotion(false);
    expect(renderEdge(visual).dot).toBeNull();
  });

  it("dimmed edges are dashed and half transparent", () => {
    stubReducedMotion(false);
    const { path } = renderEdge("dimmed");
    expect(path.style.strokeDasharray).toBe("4 4");
    expect(path.style.opacity).toBe("0.5");
    expect(path.style.stroke).toBe("var(--fm-border)");
  });

  it("taken is accent 2 px, waiting is the hover border 1.5 px, neutral keeps the canvas default", () => {
    stubReducedMotion(false);
    const taken = renderEdge("taken").path;
    expect(taken.style.stroke).toBe("var(--fm-accent)");
    expect(taken.style.strokeWidth).toBe("2");
    expect(taken.style.strokeDasharray).toBe("");
    const waiting = renderEdge("waiting").path;
    expect(waiting.style.stroke).toBe("var(--fm-border-hover)");
    expect(waiting.style.strokeWidth).toBe("1.5");
    const neutral = renderEdge(undefined);
    expect(neutral.group).toHaveAttribute("data-edge-visual", "neutral");
    expect(neutral.path.style.stroke).toBe("");
  });

  it("keeps the arrow marker", () => {
    stubReducedMotion(false);
    expect(renderEdge("taken").path).toHaveAttribute("marker-end", "url(#arrow)");
  });
});
