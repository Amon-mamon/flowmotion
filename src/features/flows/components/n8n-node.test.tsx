import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FlowCanvas, type FlowCanvasReplay } from "@/features/flows/components/flow-canvas";
import { ServiceLogo } from "@/features/flows/components/service-logo";
import { readyFlow, readyNodes } from "@/features/flows/fixtures";
import type { EdgeVisual, NodeReplayVisual, NodeRunState } from "@/features/flows/replay/machine";
import type { FlowDetail, FlowNodeView } from "@/features/flows/schemas";
import { useFlowCanvasStore } from "@/stores/flow-canvas";

const base = "n8n-nodes-base.";
const at = (column: number, row: number) => ({ x: 250 + 220 * column, y: 300 + 160 * row });
const node = (overrides: Partial<FlowNodeView>): FlowNodeView => ({
  ...readyNodes[1]!,
  credential: null,
  isTrigger: false,
  inputs: 1,
  outputs: 1,
  outputLabels: [""],
  ...overrides,
});

afterEach(() => {
  useFlowCanvasStore.setState({ selectedNodeKey: null });
});

function renderCanvas(flow: Pick<FlowDetail, "nodes" | "edges">) {
  render(<FlowCanvas flow={flow} />);
  return within(screen.getByRole("region", { name: "Flow canvas" }));
}

const tile = (key: string) => document.querySelector(`[data-node-key="${key}"]`) as HTMLElement;
const nodeButtons = () =>
  Array.from(document.querySelectorAll<HTMLButtonElement>("[data-node-key] > button[aria-haspopup]"));

describe("ServiceLogo (R2)", () => {
  it("renders a service logo as one decorative <svg> with one <path>", () => {
    const { container } = render(<ServiceLogo nodeType={`${base}postgres`} className="size-8" />);
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(1);
    expect(svgs[0]).toHaveAttribute("aria-hidden", "true");
    expect(svgs[0]).toHaveAttribute("viewBox", "0 0 24 24");
    expect(svgs[0]).toHaveAttribute("fill", "currentColor");
    expect(svgs[0]).toHaveAttribute("data-service-logo", "postgresql");
    expect(svgs[0]!.querySelectorAll("path")).toHaveLength(1);
    expect(svgs[0]!.querySelector("path")!.getAttribute("d")).toMatch(/^M/);
  });

  it.each([`${base}slack`, `${base}if`, `${base}somethingUnknown`])("%s renders the lucide fallback", (nodeType) => {
    const { container } = render(<ServiceLogo nodeType={nodeType} className="size-8" />);
    const svg = container.querySelector("svg")!;
    expect(svg).not.toHaveAttribute("data-service-logo");
    expect(svg).toHaveClass("lucide");
    expect(svg).toHaveAttribute("aria-hidden", "true");
  });
});

describe("N8nNode (design.md Canvas (n8n style))", () => {
  it("draws logos for logo services and the lucide icon for the rest", () => {
    renderCanvas(readyFlow);
    expect(tile("log_order").querySelector("svg[data-service-logo='postgresql']")).not.toBeNull();
    expect(tile("notify_team").querySelector("svg[data-service-logo]")).toBeNull();
    expect(tile("notify_team").querySelector("svg.lucide")).not.toBeNull();
    expect(tile("is_paid").querySelector("svg[data-service-logo]")).toBeNull();
  });

  it("an if node shows true / false beside its two output dots and its edges have no label", () => {
    renderCanvas(readyFlow);
    const labels = Array.from(tile("is_paid").parentElement!.querySelectorAll("[data-output-label]"));
    expect(labels.map((label) => [label.textContent, label.getAttribute("title")])).toEqual([
      ["true", "true"],
      ["false", "false"],
    ]);
    // Beside the dots: the labels sit at the two output handle heights (64 px tile).
    const tops = labels.map((label) => parseFloat((label as HTMLElement).style.top));
    expect(tops[0]).toBeCloseTo(64 / 3, 3);
    expect(tops[1]).toBeCloseTo((64 * 2) / 3, 3);
    expect(tile("notify_team").querySelector("[data-output-label]")).toBeNull();
    expect(document.querySelectorAll(".react-flow__edge-text")).toHaveLength(0);
  });

  it("a switch with 4 outputs is 80 px tall and labels each output", () => {
    renderCanvas({
      nodes: [
        node({
          key: "route",
          label: "Route",
          nodeType: `${base}switch`,
          outputs: 4,
          outputLabels: ["paid", "refunded", "pending", "fallback"],
          position: at(0, 0),
        }),
      ],
      edges: [],
    });
    expect(tile("route").style.height).toBe("80px");
    expect(tile("route").style.width).toBe("64px");
    expect(tile("route").querySelectorAll(".react-flow__handle.source")).toHaveLength(4);
    expect(Array.from(tile("route").querySelectorAll("[data-output-label]")).map((el) => el.textContent)).toEqual([
      "paid",
      "refunded",
      "pending",
      "fallback",
    ]);
  });

  it("the trigger shows the bolt and the sr-only word Trigger; other nodes do not", () => {
    renderCanvas(readyFlow);
    const trigger = tile("order_webhook");
    expect(trigger.querySelector("[data-trigger-bolt]")).toHaveAttribute("aria-hidden", "true");
    const sr = within(trigger).getByText("Trigger");
    expect(sr).toHaveClass("sr-only");
    expect(trigger.querySelector("button")).toHaveClass("rounded-l-[32px]");
    expect(tile("is_paid").querySelector("[data-trigger-bolt]")).toBeNull();
    expect(within(tile("is_paid")).queryByText("Trigger")).not.toBeInTheDocument();
  });

  it("shows the key icon with sr-only text when a credential is needed", () => {
    renderCanvas(readyFlow);
    const marker = tile("notify_team").querySelector("[data-needs-credential]")!;
    expect(within(marker as HTMLElement).getByText("Needs a credential")).toHaveClass("sr-only");
    expect(tile("is_paid").querySelector("[data-needs-credential]")).toBeNull();
  });

  it("the accessible name is the full label then the short type", () => {
    const canvas = renderCanvas(readyFlow);
    expect(canvas.getByRole("button", { name: /^Notify team slack Needs a credential$/ })).toBeInTheDocument();
    expect(canvas.getByRole("button", { name: /^Order webhook webhook Trigger$/ })).toBeInTheDocument();
  });

  it("Tab order is graph order and Enter opens the inspector", () => {
    renderCanvas({ nodes: [...readyFlow.nodes].reverse(), edges: readyFlow.edges });
    const buttons = nodeButtons();
    expect(buttons.map((button) => button.closest("[data-node-key]")!.getAttribute("data-node-key"))).toEqual(
      readyNodes.map((n) => n.key),
    );
    for (const button of buttons) expect(button.tabIndex).toBe(0);

    const target = buttons[2]!;
    target.focus();
    expect(target).toHaveFocus();
    fireEvent.keyDown(target, { key: "Enter" });
    expect(useFlowCanvasStore.getState().selectedNodeKey).toBe("notify_team");
    expect(target).toHaveAttribute("data-selected", "true");
    expect(target).toHaveAttribute("aria-expanded", "true");
    expect(target).toHaveClass("border-2", "border-primary");

    useFlowCanvasStore.setState({ selectedNodeKey: null });
    fireEvent.keyDown(buttons[0]!, { key: " " });
    expect(useFlowCanvasStore.getState().selectedNodeKey).toBe("order_webhook");
  });

  it("renders labels and output names as literal text, never HTML", () => {
    renderCanvas({
      nodes: [
        node({
          key: "html",
          label: "<b>x</b>",
          nodeType: `${base}if`,
          outputs: 2,
          outputLabels: ["<i>yes</i>", "no"],
          position: at(0, 0),
        }),
      ],
      edges: [],
    });
    expect(screen.getByText("<b>x</b>")).toBeInTheDocument();
    expect(screen.getByText("<i>yes</i>")).toBeInTheDocument();
    expect(tile("html").querySelector("b")).toBeNull();
    expect(tile("html").parentElement!.querySelector("i")).toBeNull();
  });
});

describe("N8nNode replay visuals (OC-23, design.md Test replay)", () => {
  const visualsOf = (entries: [string, NodeRunState, boolean?][]) =>
    new Map<string, NodeReplayVisual>(entries.map(([key, state, current]) => [key, { state, current: current ?? false }]));

  function renderReplay(nodeVisuals: Map<string, NodeReplayVisual>, overrides: Partial<FlowCanvasReplay> = {}) {
    const onSelect = vi.fn();
    const replay: FlowCanvasReplay = {
      nodeVisuals,
      edgeVisuals: new Map<string, EdgeVisual>(),
      pulseMs: 500,
      onSelect,
      followKey: null,
      ...overrides,
    };
    render(<FlowCanvas flow={readyFlow} replay={replay} />);
    return onSelect;
  }

  it.each([
    ["waiting", "Waiting"],
    ["running", "Running"],
    ["passed", "Ran"],
    ["failed", "Problem"],
    ["stopped", "Stopped on purpose"],
    ["faded", "Not reached"],
  ] as const)("%s sets data-run-state and appends the sr-only word %s", (state, word) => {
    renderReplay(visualsOf([["is_paid", state]]));
    expect(tile("is_paid")).toHaveAttribute("data-run-state", state);
    const sr = tile("is_paid").querySelector("[data-run-sr]")!;
    expect(sr).toHaveClass("sr-only");
    expect(sr.textContent).toBe(word);
    const button = tile("is_paid").querySelector("button")!;
    expect(button.textContent!.endsWith(word)).toBe(true);
  });

  it("a node without a step is neutral: no run state word", () => {
    renderReplay(visualsOf([]));
    expect(tile("is_paid")).toHaveAttribute("data-run-state", "neutral");
    expect(tile("is_paid").querySelector("[data-run-sr]")).toBeNull();
  });

  it("failed shows Problem under the name, an accent border, and the filled badge", () => {
    renderReplay(visualsOf([["is_paid", "failed"]]));
    const problem = tile("is_paid").querySelector("[data-run-problem]")!;
    expect(problem.textContent).toBe("Problem");
    expect(problem).toHaveAttribute("aria-hidden", "true");
    expect(tile("is_paid").querySelector("button")).toHaveClass("border-2", "border-primary");
    expect(tile("is_paid").querySelector("[data-run-badge='failed']")).toHaveClass("bg-primary");
    expect(tile("notify_team").querySelector("[data-run-problem]")).toBeNull();
  });

  it("running glows; passed and stopped show their badge; faded is at 35 % opacity", () => {
    renderReplay(
      visualsOf([
        ["order_webhook", "passed"],
        ["is_paid", "running", true],
        ["notify_team", "stopped"],
        ["log_order", "faded"],
      ]),
    );
    expect(tile("is_paid").querySelector("button")).toHaveClass("fm-replay-running", "border-2", "border-primary");
    expect(tile("is_paid").querySelector("[data-run-badge]")).toBeNull();
    expect(tile("order_webhook").querySelector("[data-run-badge='passed']")).toHaveAttribute("aria-hidden", "true");
    expect(tile("notify_team").querySelector("[data-run-badge='stopped']")).not.toBeNull();
    expect(tile("log_order")).toHaveClass("opacity-35");
    expect(tile("order_webhook")).not.toHaveClass("opacity-35");
  });

  it("the current step gets the static ring and aria-current", () => {
    renderReplay(visualsOf([["is_paid", "running", true], ["order_webhook", "passed"]]));
    const current = tile("is_paid").querySelector("button")!;
    expect(current).toHaveAttribute("aria-current", "step");
    expect(current).toHaveClass("outline-2", "outline-primary");
    expect(tile("order_webhook").querySelector("button")).not.toHaveAttribute("aria-current");
  });

  it("Enter or a click on a node calls onSelect and never opens the inspector", () => {
    const onSelect = renderReplay(visualsOf([["is_paid", "passed"]]));
    const button = tile("is_paid").querySelector("button")!;
    expect(button).not.toHaveAttribute("aria-haspopup");
    fireEvent.keyDown(button, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("is_paid");
    fireEvent.click(tile("notify_team").querySelector("button")!);
    expect(onSelect).toHaveBeenCalledWith("notify_team");
    expect(useFlowCanvasStore.getState().selectedNodeKey).toBeNull();
  });

  it("ignores the inspector selection in replay mode", () => {
    useFlowCanvasStore.setState({ selectedNodeKey: "is_paid" });
    renderReplay(visualsOf([["is_paid", "passed"]]));
    const button = tile("is_paid").querySelector("button")!;
    expect(button).not.toHaveAttribute("data-selected");
    expect(button).not.toHaveClass("border-2");
  });

  it("without replay there is no run state", () => {
    renderCanvas(readyFlow);
    expect(document.querySelector("[data-run-state]")).toBeNull();
    expect(document.querySelector("[data-run-badge]")).toBeNull();
  });
});
