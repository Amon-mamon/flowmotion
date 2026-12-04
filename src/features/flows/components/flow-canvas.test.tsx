import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// R3c-11: the panel row click must center the canvas on the node at the current
// zoom (300 ms, instant under reduced motion). The real React Flow instance is
// replaced by one whose `onInit` hands over a setCenter / getZoom double.
const xyflow = vi.hoisted(() => ({
  setCenter: vi.fn(),
  getZoom: vi.fn(() => 1.25),
}));

vi.mock("@xyflow/react", () => ({
  Background: () => null,
  BackgroundVariant: { Dots: "dots" },
  Controls: () => null,
  MarkerType: { ArrowClosed: "arrowclosed" },
  Position: { Left: "left", Right: "right" },
  ReactFlow: ({ onInit }: { onInit: (instance: unknown) => void }) => {
    onInit({ setCenter: xyflow.setCenter, getZoom: xyflow.getZoom });
    return <div data-testid="react-flow" />;
  },
}));

import { FlowCanvas } from "@/features/flows/components/flow-canvas";
import { FlowExplanationPanel } from "@/features/flows/components/flow-explanation-panel";
import { readyExplanation, readyFlow } from "@/features/flows/fixtures";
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
