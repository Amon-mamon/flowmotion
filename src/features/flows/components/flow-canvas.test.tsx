import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// R3c-11: the panel row click must center the canvas on the node at the current
// zoom (300 ms, instant under reduced motion). The real React Flow instance is
// replaced by one whose `onInit` hands over a setCenter / getZoom double.
const xyflow = vi.hoisted(() => ({
  setCenter: vi.fn(),
  getZoom: vi.fn(() => 1.25),
  getViewport: vi.fn(() => ({ x: 0, y: 0, zoom: 1.25 })),
  props: { current: null as null | Record<string, unknown> },
}));

vi.mock("@xyflow/react", () => ({
  Background: () => null,
  BackgroundVariant: { Dots: "dots" },
  Controls: () => null,
  MarkerType: { ArrowClosed: "arrowclosed" },
  Position: { Left: "left", Right: "right" },
  ReactFlow: (props: { onInit: (instance: unknown) => void }) => {
    xyflow.props.current = props;
    props.onInit({ setCenter: xyflow.setCenter, getZoom: xyflow.getZoom, getViewport: xyflow.getViewport });
    return <div data-testid="react-flow" />;
  },
}));

import { FlowCanvas, type FlowCanvasReplay } from "@/features/flows/components/flow-canvas";
import { FlowExplanationPanel } from "@/features/flows/components/flow-explanation-panel";
import { readyEdges, readyExplanation, readyFlow } from "@/features/flows/fixtures";
import type { FlowCanvasEdge, FlowCanvasNode } from "@/features/flows/graph";
import type { EdgeVisual, NodeReplayVisual } from "@/features/flows/replay/machine";
import { useFlowCanvasStore } from "@/stores/flow-canvas";

// `fetch_order` sits at column 2, row 1 (contract layout), n8n tile 64 × 64.
const FETCH_ORDER_CENTER = { x: 250 + 220 * 2 + 64 / 2, y: 300 + 160 * 1 + 64 / 2 };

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

function renderCanvas() {
  render(
    <>
      <FlowCanvas flow={readyFlow} />
      <FlowExplanationPanel explanation={readyExplanation} />
    </>,
  );
}

beforeEach(() => {
  xyflow.setCenter.mockClear();
  xyflow.getZoom.mockClear();
  useFlowCanvasStore.setState({ selectedNodeKey: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
  useFlowCanvasStore.setState({ selectedNodeKey: null });
});

describe("FlowCanvas centering (R3c-11)", () => {
  it("centers the selected node at the current zoom over 300 ms", () => {
    stubReducedMotion(false);
    renderCanvas();
    fireEvent.click(screen.getByRole("button", { name: /3\. Fetch order details/ }));

    expect(xyflow.setCenter).toHaveBeenCalledTimes(1);
    expect(xyflow.setCenter).toHaveBeenCalledWith(FETCH_ORDER_CENTER.x, FETCH_ORDER_CENTER.y, {
      zoom: 1.25,
      duration: 300,
    });
  });

  it("centers instantly when the user asked for reduced motion", () => {
    stubReducedMotion(true);
    renderCanvas();
    fireEvent.click(screen.getByRole("button", { name: /3\. Fetch order details/ }));

    expect(xyflow.setCenter).toHaveBeenCalledWith(FETCH_ORDER_CENTER.x, FETCH_ORDER_CENTER.y, {
      zoom: 1.25,
      duration: 0,
    });
  });
});

describe("FlowCanvas replay mode (OC-23)", () => {
  const firstEdge = readyEdges[0]!;

  function replayOf(overrides: Partial<FlowCanvasReplay> = {}): FlowCanvasReplay {
    return {
      nodeVisuals: new Map<string, NodeReplayVisual>([["is_paid", { state: "running", current: true }]]),
      edgeVisuals: new Map<string, EdgeVisual>([[firstEdge.id, "pulse"]]),
      pulseMs: 250,
      onSelect: vi.fn(),
      followKey: null,
      ...overrides,
    };
  }

  const lastProps = () =>
    xyflow.props.current as {
      nodes: FlowCanvasNode[];
      edges: FlowCanvasEdge[];
      edgeTypes: Record<string, unknown>;
      onNodeClick: (event: unknown, node: { id: string }) => void;
    };

  it("node and edge data carry their visual, edges use the replay edge", () => {
    stubReducedMotion(false);
    render(<FlowCanvas flow={readyFlow} replay={replayOf()} />);
    const { nodes, edges, edgeTypes } = lastProps();
    expect(nodes.find((n) => n.id === "is_paid")!.data.replay?.visual).toEqual({ state: "running", current: true });
    expect(edges.every((edge) => edge.type === "replayEdge")).toBe(true);
    expect(edges.find((edge) => edge.id === firstEdge.id)!.data?.replay).toEqual({
      visual: "pulse",
      pulseMs: 250,
      playing: true,
      playRun: 0,
    });
    expect(edgeTypes).toHaveProperty("replayEdge");
  });

  it("a node click calls onSelect, not the inspector store", () => {
    stubReducedMotion(false);
    const replay = replayOf();
    render(<FlowCanvas flow={readyFlow} replay={replay} />);
    lastProps().onNodeClick({}, { id: "notify_team" });
    expect(replay.onSelect).toHaveBeenCalledWith("notify_team");
    expect(useFlowCanvasStore.getState().selectedNodeKey).toBeNull();
  });

  it("centres followKey when its tile is outside the viewport (300 ms)", () => {
    stubReducedMotion(false);
    // jsdom has no layout: the canvas is 0 × 0, so every tile is outside it.
    render(<FlowCanvas flow={readyFlow} replay={replayOf({ followKey: "fetch_order" })} />);
    expect(xyflow.setCenter).toHaveBeenCalledWith(FETCH_ORDER_CENTER.x, FETCH_ORDER_CENTER.y, {
      zoom: 1.25,
      duration: 300,
    });
  });

  it("does not move when the followed tile is already in view", () => {
    stubReducedMotion(false);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(4000);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(4000);
    render(<FlowCanvas flow={readyFlow} replay={replayOf({ followKey: "fetch_order" })} />);
    expect(xyflow.setCenter).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("centres instantly under reduced motion and ignores the inspector selection", () => {
    stubReducedMotion(true);
    useFlowCanvasStore.setState({ selectedNodeKey: "is_paid" });
    render(<FlowCanvas flow={readyFlow} replay={replayOf({ followKey: "fetch_order" })} />);
    expect(xyflow.setCenter).toHaveBeenCalledTimes(1);
    expect(xyflow.setCenter).toHaveBeenCalledWith(FETCH_ORDER_CENTER.x, FETCH_ORDER_CENTER.y, {
      zoom: 1.25,
      duration: 0,
    });
  });

  it("R4b-2: edges carry the playing flag and play counter", () => {
    stubReducedMotion(false);
    render(<FlowCanvas flow={readyFlow} replay={replayOf({ playing: false, playRun: 2 })} />);
    expect(lastProps().edges.find((edge) => edge.id === firstEdge.id)!.data?.replay).toMatchObject({
      playing: false,
      playRun: 2,
    });
  });

  it("R4b-3: the replay canvas label says Enter shows a step's details", () => {
    stubReducedMotion(false);
    const { unmount } = render(<FlowCanvas flow={readyFlow} replay={replayOf()} />);
    expect((lastProps() as unknown as { "aria-label": string })["aria-label"]).toBe(
      "Flow diagram. Use Tab to move between nodes and Enter to show a step's details.",
    );
    unmount();
    render(<FlowCanvas flow={readyFlow} />);
    expect((lastProps() as unknown as { "aria-label": string })["aria-label"]).toBe(
      "Flow diagram. Use Tab to move between nodes and Enter to open a node.",
    );
  });

  it("without replay the edges stay static smooth-step edges", () => {
    stubReducedMotion(false);
    render(<FlowCanvas flow={readyFlow} />);
    expect(lastProps().edges.every((edge) => edge.type === "smoothstep" && edge.data === undefined)).toBe(true);
    expect(lastProps().nodes.every((node) => node.data.replay === undefined)).toBe(true);
  });
});
