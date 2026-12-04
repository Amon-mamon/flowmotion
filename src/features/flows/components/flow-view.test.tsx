import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const notFound = vi.fn();
const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    search: "",
    pathname: "/flows/flow",
    replace: vi.fn(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state.search,
  };
  // router.replace updates the mocked search params, so the component re-renders
  // from the URL like it does in the app (R3d-6).
  state.replace.mockImplementation((url: string) => {
    const query = url.split("?")[1] ?? "";
    state.search = query;
    listeners.forEach((listener) => listener());
  });
  return state;
});
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useRouter: () => ({ push: vi.fn(), replace: nav.replace, refresh: vi.fn() }),
    usePathname: () => nav.pathname,
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.getSnapshot)),
    notFound: () => notFound(),
  };
});

import { FlowView } from "@/features/flows/components/flow-view";
import {
  ALL_WARNINGS,
  bugRun,
  bugSummary,
  failedFlows,
  generatingFlow,
  guideFlow,
  internalSummary,
  limitSummary,
  makeFlow,
  minimalFlow,
  partialSummary,
  readyExplanation,
  readyFlow,
  simulatedRun,
  simulatedSummary,
  verifiedFlow,
} from "@/features/flows/fixtures";
import { JOB_ERROR_CODES, type FlowDetail, type JobErrorCode } from "@/features/flows/schemas";
import { fail, mockFetch, renderWithQuery } from "@/features/test-utils/render";
import type { TestRun } from "@/schemas/test-run";
import { useFlowCanvasStore } from "@/stores/flow-canvas";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  notFound.mockReset();
  nav.search = "";
  nav.replace.mockClear();
  window.localStorage.clear();
  useFlowCanvasStore.setState({ selectedNodeKey: null });
});

type ExportRoute = () => Response | Promise<Response>;
type TestRoute = TestRun | null | "error";

/** Serves `GET /api/flows/:id` (envelope), the export route, and the test route. */
function serve(flow: FlowDetail, exportRoute?: ExportRoute, testRun: TestRoute = null) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === `/api/flows/${flow.id}`) {
      return new Response(JSON.stringify({ ok: true, data: flow }), { status: 200 });
    }
    if (url === `/api/flows/${flow.id}/test`) {
      if (testRun === "error") {
        return new Response(
          JSON.stringify({ ok: false, error: { code: "INTERNAL", message: "boom" } }),
          { status: 500 },
        );
      }
      return new Response(JSON.stringify({ ok: true, data: { testRun } }), { status: 200 });
    }
    if (url === `/api/flows/${flow.id}/export` && exportRoute) return exportRoute();
    return new Response(JSON.stringify({ ok: false, error: { code: "NOT_FOUND", message: "no route" } }), {
      status: 404,
    });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const view = (flow: FlowDetail) => renderWithQuery(<FlowView flowId={flow.id} pollIntervalMs={60_000} />);

const analysisHref = (flow: FlowDetail) => `/projects/${flow.projectId}/analysis/${flow.analysisId}`;

const nodeButton = (label: string) => {
  const canvas = screen.getByRole("region", { name: "Flow canvas" });
  return within(canvas).getByRole("button", { name: new RegExp(`^${label}`) });
};

describe("FlowView: loading and errors", () => {
  it("shows a skeleton, then an error state with retry", async () => {
    mockFetch([{ match: () => true, respond: () => fail("INTERNAL", "boom", 500) }]);
    renderWithQuery(<FlowView flowId={readyFlow.id} />);
    expect(screen.getByRole("status", { name: "Loading flow" })).toBeInTheDocument();
    expect(await screen.findByText("Could not load flow")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("an unknown flow is a 404", async () => {
    mockFetch([{ match: () => true, respond: () => fail("NOT_FOUND", "Not found", 404) }]);
    renderWithQuery(<FlowView flowId={readyFlow.id} />);
    await waitFor(() => expect(notFound).toHaveBeenCalled());
  });
});

describe("FlowView: generating", () => {
  it("shows the header, the exact text, a skeleton canvas, and no export panel", async () => {
    serve(generatingFlow);
    view(generatingFlow);
    expect(await screen.findByRole("heading", { level: 1, name: generatingFlow.name })).toBeInTheDocument();
    expect(screen.getByText("Generating your flow. This usually takes less than two minutes.")).toBeInTheDocument();
    expect(screen.getByTestId("canvas-skeleton")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to analysis" })).toHaveAttribute(
      "href",
      analysisHref(generatingFlow),
    );
    expect(screen.getByTestId("flow-repo")).toHaveTextContent(generatingFlow.repoFullName);
    expect(screen.queryByText("Export to n8n")).not.toBeInTheDocument();
    expect(screen.queryByText("Valid")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download n8n JSON" })).not.toBeInTheDocument();
  });
});

describe("FlowView: failed", () => {
  const EXPECTED: Readonly<Record<JobErrorCode, string>> = {
    GENERATION_EXHAUSTED: "Could not generate a valid flow after 3 attempts.",
    AI_UNAVAILABLE: "The AI service did not respond. Try again later.",
    AI_DISABLED: "AI generation is not enabled yet.",
    GITHUB_ACCESS_LOST: "Flow Motion can no longer read this repository. Reconnect GitHub and try again.",
    JOB_EXPIRED: "Generation stopped making progress and was cancelled. Try again.",
    PROJECT_INVALID: "Something went wrong while generating this flow. Try again.",
    BRANCH_NOT_FOUND: "Something went wrong while generating this flow. Try again.",
    MODEL_OUTPUT_INVALID: "Something went wrong while generating this flow. Try again.",
    INTERNAL: "Something went wrong while generating this flow. Try again.",
  };

  it.each(JOB_ERROR_CODES)("%s shows its exact message and the way back", async (code) => {
    const flow = failedFlows[code];
    serve(flow);
    view(flow);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveAttribute("data-error-code", code);
    expect(within(alert).getByText(EXPECTED[code])).toBeInTheDocument();
    expect(within(alert).getByRole("link", { name: "Back to analysis" })).toHaveAttribute(
      "href",
      analysisHref(flow),
    );
    expect(screen.queryByText("Export to n8n")).not.toBeInTheDocument();
    expect(screen.queryByTestId("canvas-skeleton")).not.toBeInTheDocument();
    // No retry here (the user retries from the recommendation card) and no provider name.
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/openrouter|anthropic|claude|gpt/i);
  });

  it("a failed flow without a code uses the generic message", async () => {
    const flow = { ...failedFlows.INTERNAL, errorCode: null };
    serve(flow);
    view(flow);
    expect(
      await screen.findByText("Something went wrong while generating this flow. Try again."),
    ).toBeInTheDocument();
  });
});

describe("FlowView: ready", () => {
  it("header shows the Valid level with its exact sentence and the n8n version", async () => {
    serve(readyFlow);
    view(readyFlow);
    expect(await screen.findByRole("heading", { level: 1, name: readyFlow.name })).toBeInTheDocument();
    expect(screen.getByTestId("flow-description")).toHaveTextContent(readyFlow.description!);
    const level = within(screen.getByTestId("flow-level"));
    expect(level.getByText("Valid")).toBeInTheDocument();
    expect(
      level.getByText("Passed Flow Motion's structure checks. It has not been tested with mock data yet."),
    ).toBeInTheDocument();
    expect(level.getByText("Compatible with n8n 1.74")).toBeInTheDocument();
    // Phase 3 has no test panel, Run test button, or Simulated badge.
    expect(screen.queryByText(/Simulated/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Run test/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/guarantee/i);
  });

  it("shows the category badge, size badge, and size line under the heading (Phase 3c)", async () => {
    serve(readyFlow);
    view(readyFlow);
    const badges = within(await screen.findByTestId("flow-badges"));
    expect(badges.getByText("Notifications and alerts")).toBeInTheDocument();
    expect(badges.getByText("Advanced")).toBeInTheDocument();
    expect(badges.getByText("7 steps · 3 services · 1 branch point")).toBeInTheDocument();
  });

  it("uses the singular size line and omits zero services and branch points", async () => {
    serve(minimalFlow);
    view(minimalFlow);
    const badges = within(await screen.findByTestId("flow-badges"));
    expect(badges.getByText("Quick")).toBeInTheDocument();
    expect(badges.getByText("1 step")).toBeInTheDocument();
    expect(badges.queryByText(/services/)).not.toBeInTheDocument();
    expect(badges.queryByText(/branch point/)).not.toBeInTheDocument();
  });

  it("shows the category badge but no size badge while generating", async () => {
    serve(generatingFlow);
    view(generatingFlow);
    const badges = within(await screen.findByTestId("flow-badges"));
    expect(badges.getByText("Other")).toBeInTheDocument();
    expect(badges.queryByText("Quick")).not.toBeInTheDocument();
    expect(badges.queryByText("Standard")).not.toBeInTheDocument();
    expect(badges.queryByText("Advanced")).not.toBeInTheDocument();
  });

  it("canvas renders a card per node with type, Trigger tag, and credential marker, in graph order", async () => {
    serve(readyFlow);
    view(readyFlow);
    const canvas = within(await screen.findByRole("region", { name: "Flow canvas" }));
    const buttons = canvas
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("aria-haspopup"));
    expect(buttons.map((button) => button.querySelector("span span")?.textContent)).toEqual([
      "Order webhook",
      "Is paid order",
      "Notify team",
      "Fetch order details",
      "Join branches",
      "Log order",
      "Reply to caller",
    ]);

    const card = (key: string) => document.querySelector(`[data-node-key="${key}"]`) as HTMLElement;
    expect(within(card("notify_team")).getByText("slack")).toBeInTheDocument();
    expect(within(card("order_webhook")).getByText("Trigger")).toBeInTheDocument();
    expect(within(card("is_paid")).queryByText("Trigger")).not.toBeInTheDocument();
    expect(card("notify_team").querySelector("[data-needs-credential]")).not.toBeNull();
    expect(card("is_paid").querySelector("[data-needs-credential]")).toBeNull();
    // Read-only: zoom controls, no minimap.
    expect(canvas.getByRole("button", { name: /zoom in/i })).toBeInTheDocument();
    expect(document.querySelector(".react-flow__minimap")).toBeNull();
  });

  it("n8n style: the if node shows true and false beside its outputs; edges carry no labels (D-111)", async () => {
    serve(readyFlow);
    view(readyFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    await waitFor(() => expect(document.querySelectorAll(".react-flow__edge").length).toBe(readyFlow.edges.length));
    expect(document.querySelectorAll(".react-flow__edge-text")).toHaveLength(0);
    const ifNode = document.querySelector('.react-flow__node[data-id="is_paid"]');
    expect(ifNode).not.toBeNull();
    const outputs = Array.from(ifNode!.querySelectorAll("[data-output-label]")).map((el) => el.textContent);
    expect(outputs).toEqual(["true", "false"]);
  });

  it("a node click opens the inspector with its rows; the close button closes it", async () => {
    serve(readyFlow);
    view(readyFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(nodeButton("Notify team"));
    const dialog = within(await screen.findByRole("dialog", { name: "Notify team" }));
    // The page behind the modal drawer is hidden from assistive tech, so query the DOM directly.
    const selectedCard = document.querySelector('[data-node-key="notify_team"] button');
    expect(selectedCard).toHaveAttribute("data-selected", "true");
    expect(selectedCard).toHaveClass("border-primary");

    expect(dialog.getByText("Type")).toBeInTheDocument();
    expect(dialog.getByTestId("inspector-short-type")).toHaveTextContent("slack");
    expect(dialog.getByText("n8n-nodes-base.slack")).toBeInTheDocument();
    expect(dialog.getByText("Parameters")).toBeInTheDocument();
    const tree = within(dialog.getByTestId("param-tree"));
    expect(tree.getByText("channel")).toBeInTheDocument();
    expect(tree.getByText("YOUR_SLACK_CHANNEL")).toBeInTheDocument();
    expect(tree.getByText("New paid order {{ $json.id }}")).toBeInTheDocument();
    expect(dialog.getByText("Credential")).toBeInTheDocument();
    expect(dialog.getByText("Needs a Slack credential in n8n")).toBeInTheDocument();
    expect(dialog.getByText("Source files")).toBeInTheDocument();
    expect(dialog.getByText("src/app/api/orders/route.ts")).toBeInTheDocument();
    // Notes row is omitted when null; nothing is editable.
    expect(dialog.queryByText("Notes")).not.toBeInTheDocument();
    expect(dialog.queryByRole("textbox")).not.toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(useFlowCanvasStore.getState().selectedNodeKey).toBeNull();
  });

  it("the node wrapper accepts pointer events and a wrapper click opens the inspector once", async () => {
    serve(readyFlow);
    view(readyFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    const wrapper = document.querySelector('.react-flow__node[data-id="notify_team"]') as HTMLElement;
    expect(wrapper).not.toBeNull();
    // R3a-1: without onNodeClick React Flow puts pointer-events: none on the wrapper.
    expect(wrapper.style.pointerEvents).not.toBe("none");

    fireEvent.click(wrapper);
    expect(await screen.findByRole("dialog", { name: "Notify team" })).toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(useFlowCanvasStore.getState().selectedNodeKey).toBe("notify_team");
  });

  it.each([
    ["Enter", "Enter"],
    ["Space", " "],
  ])("%s on a focused node opens the inspector and Esc closes it", async (_name, key) => {
    serve(readyFlow);
    view(readyFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    const node = nodeButton("Order webhook");
    node.focus();
    expect(node).toHaveFocus();
    fireEvent.keyDown(node, { key });

    const dialog = await screen.findByRole("dialog", { name: "Order webhook" });
    const rows = within(dialog);
    expect(rows.getByText("No credential needed")).toBeInTheDocument();
    expect(rows.getByText("Notes")).toBeInTheDocument();
    expect(rows.getByText("Receives the same payload the app posts to /api/orders.")).toBeInTheDocument();

    fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(useFlowCanvasStore.getState().selectedNodeKey).toBeNull();
  });

  it("empty inspector rows use the exact empty texts", async () => {
    serve(minimalFlow);
    view(minimalFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    fireEvent.click(nodeButton("Start"));
    const dialog = within(await screen.findByRole("dialog", { name: "Start" }));
    expect(dialog.getByText("No parameters")).toBeInTheDocument();
    expect(dialog.getByText("No credential needed")).toBeInTheDocument();
    expect(dialog.getByText("None")).toBeInTheDocument();
    expect(dialog.queryByText("Notes")).not.toBeInTheDocument();
  });

  it("an HTML string in a name, label, param, or note stays literal text", async () => {
    const html = '<img src=x onerror="alert(1)">';
    const flow: FlowDetail = {
      ...readyFlow,
      name: "<h1>Pwn</h1>",
      description: "<script>alert(1)</script>",
      nodes: readyFlow.nodes.map((node) =>
        node.key === "notify_team"
          ? {
              ...node,
              label: "<b>Notify</b>",
              params: { channel: html, nested: { "<i>key</i>": ["<u>deep</u>"] } },
              credential: "<em>Slack</em>",
              sourceFiles: ["<a href=x>file</a>"],
              notes: "<marquee>note</marquee>",
            }
          : node,
      ),
      checklist: {
        credentials: [{ name: "<em>Slack</em>", usedBy: ["<b>Notify</b>"] }],
        placeholders: [{ name: "<s>YOUR_X</s>", usedBy: ["<b>Notify</b>"] }],
        warnings: ["<blink>warn</blink>"],
      },
    };
    serve(flow);
    view(flow);
    expect(await screen.findByRole("heading", { level: 1, name: "<h1>Pwn</h1>" })).toBeInTheDocument();
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(screen.getByText("<blink>warn</blink>")).toBeInTheDocument();
    expect(screen.getByText("<s>YOUR_X</s>")).toBeInTheDocument();

    fireEvent.click(nodeButton("<b>Notify</b>"));
    const dialog = within(await screen.findByRole("dialog", { name: "<b>Notify</b>" }));
    expect(dialog.getByText(html)).toBeInTheDocument();
    expect(dialog.getByText("<i>key</i>")).toBeInTheDocument();
    expect(dialog.getByText("<u>deep</u>")).toBeInTheDocument();
    expect(dialog.getByText("Needs a <em>Slack</em> credential in n8n")).toBeInTheDocument();
    expect(dialog.getByText("<a href=x>file</a>")).toBeInTheDocument();
    expect(dialog.getByText("<marquee>note</marquee>")).toBeInTheDocument();

    for (const tag of ["img", "script", "marquee", "blink", "b", "i", "u", "em", "s"]) {
      expect(document.body.querySelector(tag)).toBeNull();
    }
    // The only h1 is the page heading itself.
    expect(document.body.querySelectorAll("h1")).toHaveLength(1);
  });
});

describe("FlowView: How this automation works (Phase 3c)", () => {
  it("shows the summary, trigger, and steps in position order", async () => {
    serve(readyFlow);
    view(readyFlow);
    const panel = within(await screen.findByTestId("flow-explanation"));
    expect(panel.getByRole("heading", { level: 2, name: "How this automation works" })).toBeInTheDocument();
    expect(panel.getByText(readyExplanation.summary)).toBeInTheDocument();
    expect(panel.getByText("Starts when")).toBeInTheDocument();

    const rows = panel.getAllByRole("button");
    expect(rows.map((row) => row.querySelector("span")?.textContent)).toEqual([
      "Order webhook",
      "1. Is paid order",
      "2. Notify team",
      "3. Fetch order details",
      "4. Join branches",
      "5. Log order",
      "6. Reply to caller",
    ]);
    expect(panel.getByText("Built by Flow Motion from the flow itself, so it matches the file you export."))
      .toBeInTheDocument();
  });

  it("a step click selects that node and opens the inspector with What it does first", async () => {
    serve(readyFlow);
    view(readyFlow);
    const panel = within(await screen.findByTestId("flow-explanation"));
    fireEvent.click(panel.getByRole("button", { name: /3\. Fetch order details/ }));

    const dialogEl = await screen.findByRole("dialog", { name: "Fetch order details" });
    expect(useFlowCanvasStore.getState().selectedNodeKey).toBe("fetch_order");
    expect(
      document.querySelector('[data-explanation-node-key="fetch_order"]'),
    ).toHaveAttribute("data-selected", "true");

    const terms = Array.from(dialogEl.querySelectorAll("dt")).map((term) => term.textContent);
    expect(terms[0]).toBe("What it does");
    expect(within(dialogEl).getByText("Reads the full order from your API.")).toBeInTheDocument();
  });

  it("the trigger row opens the trigger's inspector and marks the row selected", async () => {
    serve(readyFlow);
    view(readyFlow);
    const panel = within(await screen.findByTestId("flow-explanation"));
    fireEvent.click(panel.getByRole("button", { name: /^Order webhook/ }));
    const dialogEl = await screen.findByRole("dialog", { name: "Order webhook" });
    expect(within(dialogEl).getByText("Starts when the app posts a new order to /orders.")).toBeInTheDocument();
    expect(document.querySelector('[data-explanation-node-key="order_webhook"]')).toHaveAttribute(
      "data-selected",
      "true",
    );
  });

  it("the selected row carries aria-current (R3c-6)", async () => {
    serve(readyFlow);
    view(readyFlow);
    const panel = within(await screen.findByTestId("flow-explanation"));
    expect(document.querySelectorAll("[data-explanation-node-key][aria-current='true']")).toHaveLength(0);

    fireEvent.click(panel.getByRole("button", { name: /3\. Fetch order details/ }));
    const current = document.querySelectorAll("[data-explanation-node-key][aria-current='true']");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("data-explanation-node-key", "fetch_order");
  });

  it("a single-node flow shows the no-steps sentence", async () => {
    serve(minimalFlow);
    view(minimalFlow);
    const panel = within(await screen.findByTestId("flow-explanation"));
    expect(panel.getByText("This flow has no steps after the trigger.")).toBeInTheDocument();
  });

  it("an explanation string containing <b>x</b> stays literal text", async () => {
    const flow: FlowDetail = {
      ...readyFlow,
      explanation: {
        ...readyExplanation,
        summary: "<b>summary</b>",
        trigger: { ...readyExplanation.trigger, text: "<b>start</b>" },
        steps: readyExplanation.steps.map((step) =>
          step.nodeKey === "notify_team" ? { ...step, text: "<b>step</b>" } : step,
        ),
      },
    };
    serve(flow);
    view(flow);
    const panel = within(await screen.findByTestId("flow-explanation"));
    expect(panel.getByText("<b>summary</b>")).toBeInTheDocument();
    expect(panel.getByText("<b>step</b>")).toBeInTheDocument();
    expect(document.body.querySelector("b")).toBeNull();

    fireEvent.click(panel.getByRole("button", { name: /2\. Notify team/ }));
    const dialogEl = await screen.findByRole("dialog", { name: "Notify team" });
    expect(within(dialogEl).getByText("<b>step</b>")).toBeInTheDocument();
    expect(dialogEl.querySelector("b")).toBeNull();
  });

  it("omits What it does when the flow has no explanation", async () => {
    const flow: FlowDetail = { ...readyFlow, explanation: null };
    serve(flow);
    view(flow);
    expect(screen.queryByTestId("flow-explanation")).not.toBeInTheDocument();
    await screen.findByRole("region", { name: "Flow canvas" });
    fireEvent.click(nodeButton("Notify team"));
    const dialogEl = await screen.findByRole("dialog", { name: "Notify team" });
    const terms = Array.from(dialogEl.querySelectorAll("dt")).map((term) => term.textContent);
    expect(terms[0]).toBe("Type");
  });
});

describe("FlowView: platform (Phase 5a, OC-27)", () => {
  it("the platform tag is first in the badge row: n8n with accessible text Platform: n8n", async () => {
    serve(readyFlow);
    view(readyFlow);
    const badges = await screen.findByTestId("flow-badges");
    const tag = badges.firstElementChild as HTMLElement;
    expect(tag).toHaveAttribute("data-platform-tag", "n8n");
    expect(tag.textContent).toBe("Platform: n8n");
  });

  it("shows the tag while generating too", async () => {
    serve(generatingFlow);
    view(generatingFlow);
    const badges = await screen.findByTestId("flow-badges");
    expect(badges.firstElementChild).toHaveAttribute("data-platform-tag", "n8n");
  });

  it("the canvas renders in the n8n style for an n8n flow", async () => {
    serve(readyFlow);
    view(readyFlow);
    const canvas = await screen.findByRole("region", { name: "Flow canvas" });
    await waitFor(() => expect(canvas.querySelector(".react-flow__node-n8n")).not.toBeNull());
  });

  it("a make flow (not live) shows Make, the coming-soon line, and no download or review button", async () => {
    serve(makeFlow);
    view(makeFlow);
    const badges = await screen.findByTestId("flow-badges");
    expect(badges.firstElementChild).toHaveAttribute("data-platform-tag", "make");
    expect(badges.firstElementChild?.textContent).toBe("Platform: Make");
    expect(await screen.findByText("Export for Make is coming soon.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review before export" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Download/ })).not.toBeInTheDocument();
    // The lists stay.
    expect(document.querySelector('[data-checklist="credentials"]')).not.toBeNull();
  });
});

describe("FlowView: export panel", () => {
  const section = (id: string) => within(document.querySelector(`[data-checklist="${id}"]`) as HTMLElement);

  it("lists credentials, values to replace, and warnings with the exact copy", async () => {
    serve(readyFlow);
    view(readyFlow);
    expect(await screen.findByRole("heading", { level: 2, name: "Export to n8n" })).toBeInTheDocument();
    expect(screen.getByText("Before you run it in n8n")).toBeInTheDocument();

    expect(section("credentials").getByText("Credentials to connect")).toBeInTheDocument();
    expect(section("credentials").getByText("Slack, used by Notify team")).toBeInTheDocument();
    expect(section("credentials").getByText("Postgres, used by Log order")).toBeInTheDocument();

    expect(section("placeholders").getByText("Values to replace")).toBeInTheDocument();
    const placeholder = section("placeholders").getByText("YOUR_SLACK_CHANNEL");
    expect(placeholder).toHaveClass("font-mono");
    expect(placeholder.closest("li")).toHaveTextContent("YOUR_SLACK_CHANNEL used by Notify team");
    expect(section("placeholders").getByText("YOUR_API_URL").closest("li")).toHaveTextContent(
      "YOUR_API_URL used by Fetch order details",
    );

    expect(section("warnings").getByText("Check before activating")).toBeInTheDocument();
    const warnings = section("warnings").getAllByRole("listitem").map((li) => li.textContent);
    expect(warnings).toEqual([...ALL_WARNINGS]);

    expect(screen.getByRole("button", { name: "Review before export" })).toBeEnabled();
  });

  it("opens the review dialog with the explanation, the checkbox, and a download locked until it is ticked", async () => {
    serve(readyFlow);
    view(readyFlow);
    fireEvent.click(await screen.findByRole("button", { name: "Review before export" }));

    const dialog = within(await screen.findByRole("dialog", { name: "Review before export" }));
    expect(
      dialog.getByText("Check what this flow does and what you need to set up before you import it into n8n."),
    ).toBeInTheDocument();
    expect(dialog.getByText("Starts when")).toBeInTheDocument();
    expect(dialog.getByText("1. Is paid order")).toBeInTheDocument();
    expect(dialog.getByText("What it does outside n8n")).toBeInTheDocument();
    expect(dialog.getByText("Sends messages to")).toBeInTheDocument();
    expect(dialog.getByText("Writes data to")).toBeInTheDocument();
    expect(dialog.getByText("Calls")).toBeInTheDocument();
    expect(dialog.getByText("Fill in after import")).toBeInTheDocument();
    expect(dialog.getByText("Postgres")).toBeInTheDocument();
    expect(dialog.getByText("YOUR_API_URL")).toBeInTheDocument();

    const downloadButton = dialog.getByRole("button", { name: "Download n8n JSON" });
    expect(downloadButton).toBeDisabled();
    fireEvent.click(
      dialog.getByRole("checkbox", {
        name: "I understand what this flow does and what I need to set up in n8n.",
      }),
    );
    expect(downloadButton).toBeEnabled();

    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("resets the checkbox every time the dialog opens", async () => {
    serve(readyFlow);
    view(readyFlow);
    const open = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Review before export" }));
      return within(await screen.findByRole("dialog", { name: "Review before export" }));
    };

    const first = await open();
    const checkbox = first.getByRole("checkbox");
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    fireEvent.click(first.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const second = await open();
    expect(second.getByRole("checkbox")).not.toBeChecked();
    expect(second.getByRole("button", { name: "Download n8n JSON" })).toBeDisabled();
  });

  it("omits the used-by part for entries with no nodes", async () => {
    const flow: FlowDetail = {
      ...readyFlow,
      checklist: {
        credentials: [{ name: "Postgres", usedBy: [] }],
        // A token that appears only in the flow name (R3a-7).
        placeholders: [{ name: "YOUR_FLOW_NAME", usedBy: [] }],
        warnings: [...ALL_WARNINGS],
      },
    };
    serve(flow);
    view(flow);
    await screen.findByRole("heading", { level: 2, name: "Export to n8n" });

    expect(section("credentials").getByText("Postgres").closest("li")).toHaveTextContent(/^Postgres$/);
    expect(section("placeholders").getByText("YOUR_FLOW_NAME").closest("li")).toHaveTextContent(/^YOUR_FLOW_NAME$/);
    expect(screen.queryByText(/used by/)).not.toBeInTheDocument();
  });

  it("empty checklist sections use the exact empty texts", async () => {
    serve(minimalFlow);
    view(minimalFlow);
    await screen.findByRole("heading", { level: 2, name: "Export to n8n" });
    expect(section("credentials").getByText("No credentials needed.")).toBeInTheDocument();
    expect(section("placeholders").getByText("Nothing to replace.")).toBeInTheDocument();
    expect(section("warnings").getAllByRole("listitem")).toHaveLength(1);
  });

  it("shows the not-yet-verified notice with the version only when importVerified is false", async () => {
    serve(readyFlow);
    const first = view(readyFlow);
    expect(await screen.findByText("Import into n8n 1.74 not yet verified")).toBeInTheDocument();
    // Export stays allowed.
    expect(screen.getByRole("button", { name: "Review before export" })).toBeEnabled();
    first.unmount();

    serve(verifiedFlow);
    view(verifiedFlow);
    await screen.findByRole("heading", { level: 2, name: "Export to n8n" });
    expect(screen.queryByText(/not yet verified/)).not.toBeInTheDocument();
  });

  it("downloads the file through a blob, showing Preparing… while pending", async () => {
    let release: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const fetchMock = serve(readyFlow, () => pending);
    const createObjectURL = vi.fn(() => "blob:flow");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
    let downloaded: { href: string; download: string } | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloaded = { href: this.href, download: this.download };
    });

    view(readyFlow);
    fireEvent.click(await screen.findByRole("button", { name: "Review before export" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Review before export" }));
    fireEvent.click(dialog.getByRole("checkbox"));
    fireEvent.click(dialog.getByRole("button", { name: "Download n8n JSON" }));
    const busy = await dialog.findByRole("button", { name: "Preparing…" });
    expect(busy).toBeDisabled();

    release(
      new Response(JSON.stringify({ name: "x", nodes: [] }, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": 'attachment; filename="notify-slack-on-new-orders.n8n.json"',
        },
      }),
    );

    expect(await dialog.findByRole("button", { name: "Download n8n JSON" })).toBeEnabled();
    expect(await dialog.findByText("Downloaded. You can close this window.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Review before export" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url === `/api/flows/${readyFlow.id}/export`)).toBe(true);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(downloaded).toEqual({ href: "blob:flow", download: "notify-slack-on-new-orders.n8n.json" });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:flow");
    expect(document.querySelector("[data-notice=review-download-error]")).toBeNull();
  });

  it.each([
    ["EXPORT_NOT_VALID", 409, "This flow cannot be exported. Generate it again from the recommendation."],
    ["RATE_LIMITED", 429, "Too many requests, try again in a minute"],
    ["INTERNAL", 500, "Could not download the file. Try again."],
  ])("%s is shown inline in the dialog", async (code, status, text) => {
    serve(
      readyFlow,
      () => new Response(JSON.stringify({ ok: false, error: { code, message: "server text" } }), { status }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    view(readyFlow);
    fireEvent.click(await screen.findByRole("button", { name: "Review before export" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Review before export" }));
    fireEvent.click(dialog.getByRole("checkbox"));
    fireEvent.click(dialog.getByRole("button", { name: "Download n8n JSON" }));
    const alert = await dialog.findByText(text);
    expect(alert).toHaveAttribute("data-notice", "review-download-error");
    expect(dialog.queryByText("server text")).not.toBeInTheDocument();
    expect(click).not.toHaveBeenCalled();
    expect(dialog.getByRole("button", { name: "Download n8n JSON" })).toBeEnabled();
  });
});

describe("FlowView: tabs and the Setup guide tab (Phase 3d)", () => {
  const setupTab = () => screen.getByRole("tab", { name: /^Setup guide/ });
  const testTab = () => screen.getByRole("tab", { name: "Test" });
  const overviewTab = () => screen.getByRole("tab", { name: "Overview" });
  const tabCount = () => screen.getByTestId("setup-tab-count");

  it("ready flow with a guide shows the header readiness, the tab count, and the guide", async () => {
    serve(guideFlow);
    view(guideFlow);
    await screen.findByRole("heading", { level: 1, name: guideFlow.name });

    const badges = within(screen.getByTestId("flow-badges"));
    expect(badges.getByText("Needs setup")).toBeInTheDocument();
    expect(screen.getByTestId("flow-readiness")).toHaveTextContent(
      "New service: Slack · Extra steps: Google",
    );

    expect(screen.getByRole("tablist", { name: "Flow sections" })).toBeInTheDocument();
    expect(overviewTab()).toHaveAttribute("aria-selected", "true");
    expect(setupTab()).toHaveAttribute("aria-selected", "false");
    expect(setupTab()).toHaveAttribute("aria-label", "Setup guide, 0 of 22 steps done");
    expect(tabCount()).toHaveTextContent("0/22");

    fireEvent.click(setupTab());
    expect(setupTab()).toHaveAttribute("aria-selected", "true");
    expect(overviewTab()).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("heading", { level: 2, name: "Set up this flow in n8n" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Flow canvas" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review before export" })).not.toBeInTheDocument();
    expect(nav.replace).toHaveBeenCalledWith("/flows/flow?tab=setup", { scroll: false });

    fireEvent.click(overviewTab());
    expect(overviewTab()).toHaveAttribute("aria-selected", "true");
    expect(nav.replace).toHaveBeenLastCalledWith("/flows/flow", { scroll: false });
    await screen.findByRole("region", { name: "Flow canvas" });
  });

  it("opens the guide when the page loads with ?tab=setup", async () => {
    nav.search = "tab=setup";
    serve(guideFlow);
    view(guideFlow);
    expect(await screen.findByRole("heading", { level: 2, name: "Set up this flow in n8n" })).toBeInTheDocument();
    expect(setupTab()).toHaveAttribute("aria-selected", "true");
  });

  it("renders the readiness badge right after the size badge, before the size line (R3d-4)", async () => {
    serve(guideFlow);
    view(guideFlow);
    await screen.findByRole("heading", { level: 1, name: guideFlow.name });
    const badges = screen.getByTestId("flow-badges");
    const size = badges.querySelector("[data-size]");
    const readiness = badges.querySelector("[data-readiness]");
    const line = within(badges).getByTestId("flow-size");
    expect(size).not.toBeNull();
    expect(readiness).not.toBeNull();
    expect(size!.compareDocumentPosition(readiness!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(readiness!.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("only the selected tab points at a rendered panel (R3d-5)", async () => {
    serve(guideFlow);
    view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    expect(overviewTab()).toHaveAttribute("aria-controls", "flow-panel-overview");
    expect(setupTab()).not.toHaveAttribute("aria-controls");

    fireEvent.click(setupTab());
    expect(setupTab()).toHaveAttribute("aria-controls", "flow-panel-setup");
    expect(overviewTab()).not.toHaveAttribute("aria-controls");
  });

  it("follows ?tab= when the URL changes after load (R3d-6)", async () => {
    serve(guideFlow);
    const { client, rerender } = view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    expect(overviewTab()).toHaveAttribute("aria-selected", "true");

    const tree = () => (
      <QueryClientProvider client={client}>
        <FlowView flowId={guideFlow.id} pollIntervalMs={60_000} />
      </QueryClientProvider>
    );

    nav.search = "tab=setup";
    rerender(tree());
    await waitFor(() => expect(setupTab()).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByRole("heading", { level: 2, name: "Set up this flow in n8n" })).toBeInTheDocument();

    nav.search = "";
    rerender(tree());
    await waitFor(() => expect(overviewTab()).toHaveAttribute("aria-selected", "true"));
  });

  it("Left and Right arrows move and select; Home and End jump", async () => {
    serve(guideFlow);
    view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });

    overviewTab().focus();
    fireEvent.keyDown(overviewTab(), { key: "ArrowRight" });
    expect(testTab()).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(testTab());

    fireEvent.keyDown(testTab(), { key: "ArrowRight" });
    expect(setupTab()).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(setupTab());

    fireEvent.keyDown(setupTab(), { key: "ArrowLeft" });
    expect(testTab()).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(testTab(), { key: "ArrowLeft" });
    expect(overviewTab()).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(overviewTab());

    fireEvent.keyDown(overviewTab(), { key: "End" });
    expect(setupTab()).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(setupTab(), { key: "Home" });
    expect(overviewTab()).toHaveAttribute("aria-selected", "true");
  });

  it("the tab loops from the last tab to the first with ArrowRight", async () => {
    serve(guideFlow);
    view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    fireEvent.keyDown(setupTab(), { key: "ArrowRight" });
    expect(overviewTab()).toHaveAttribute("aria-selected", "true");
  });

  it("only the selected tab is in the tab order", async () => {
    serve(guideFlow);
    view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    expect(overviewTab()).toHaveAttribute("tabindex", "0");
    expect(setupTab()).toHaveAttribute("tabindex", "-1");
    fireEvent.click(setupTab());
    expect(overviewTab()).toHaveAttribute("tabindex", "-1");
    expect(setupTab()).toHaveAttribute("tabindex", "0");
  });

  it("a ready flow without a setup guide shows the unavailable notice and no count", async () => {
    serve(minimalFlow);
    view(minimalFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    expect(screen.queryByTestId("setup-tab-count")).not.toBeInTheDocument();
    expect(setupTab()).not.toHaveAttribute("aria-label");

    fireEvent.click(setupTab());
    expect(
      screen.getByText(
        "The setup guide is not available for this flow. The export panel on the Overview tab still lists what to connect.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Set up this flow in n8n" })).not.toBeInTheDocument();
  });

  it("generating and failed flows show no tabs", async () => {
    serve(generatingFlow);
    const first = view(generatingFlow);
    await screen.findByText("Generating your flow. This usually takes less than two minutes.");
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    first.unmount();

    const failed = failedFlows.INTERNAL;
    serve(failed);
    view(failed);
    await screen.findByRole("alert");
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("progress is shared between the tab and the review dialog, and Open the full setup guide selects the tab", async () => {
    serve(guideFlow);
    view(guideFlow);
    await screen.findByRole("button", { name: "Review before export" });

    fireEvent.click(screen.getByRole("button", { name: "Review before export" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Review before export" }));
    const smtp = dialog.getByRole("heading", { level: 4, name: "Connect Email (SMTP)" }).closest("li");
    fireEvent.click(within(smtp as HTMLElement).getByText("Show steps"));
    fireEvent.click(
      within(smtp as HTMLElement).getByRole("checkbox", { name: /In Resend, open API Keys/ }),
    );
    expect(dialog.getByText("1 of 22 steps done")).toBeInTheDocument();

    // Open the full setup guide closes the dialog and selects the tab.
    fireEvent.click(dialog.getByRole("button", { name: "Open the full setup guide" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(setupTab()).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("1 of 22 steps done")).toBeInTheDocument();
    expect(tabCount()).toHaveTextContent("1/22");
    expect(window.localStorage.getItem(`fm:setup-guide:${guideFlow.id}:v1`)).toBe(
      JSON.stringify(["credential:smtp:1"]),
    );
  });

  it("a section label with HTML characters stays literal text", async () => {
    const flow: FlowDetail = {
      ...guideFlow,
      setupGuide: {
        ...guideFlow.setupGuide!,
        sections: guideFlow.setupGuide!.sections.map((section) =>
          section.id === "credential:smtp" ? { ...section, usedBy: ["<b>Send receipt</b>"] } : section,
        ),
      },
    };
    serve(flow);
    view(flow);
    await screen.findByRole("button", { name: "Review before export" });
    fireEvent.click(setupTab());
    expect(screen.getByText("Used by <b>Send receipt</b>")).toBeInTheDocument();
    expect(document.querySelector("b")).toBeNull();
  });
});

describe("FlowView: Test tab (Phase 4, D-106/D-108)", () => {
  const testTab = () => screen.getByRole("tab", { name: "Test" });
  const overviewTab = () => screen.getByRole("tab", { name: "Overview" });
  const setupTab = () => screen.getByRole("tab", { name: /^Setup guide/ });
  const testCalls = (fetchMock: ReturnType<typeof serve>, flow: FlowDetail) =>
    fetchMock.mock.calls.filter(([url]) => url === `/api/flows/${flow.id}/test`).length;

  it("shows Overview, Test and Setup guide in that order", async () => {
    serve(guideFlow);
    view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    expect(screen.getAllByRole("tab").map((tab) => tab.querySelector("span")?.textContent)).toEqual([
      "Overview",
      "Test",
      "Setup guide",
    ]);
  });

  it("opens the Test tab from ?tab=test", async () => {
    nav.search = "tab=test";
    serve(guideFlow, undefined, simulatedRun);
    view(guideFlow);
    expect(
      await screen.findByRole("heading", { level: 2, name: "Test this flow on mock data" }),
    ).toBeInTheDocument();
    expect(testTab()).toHaveAttribute("aria-selected", "true");
    expect(overviewTab()).toHaveAttribute("aria-selected", "false");
  });

  it("makes no test request until the Test tab is first shown", async () => {
    const fetchMock = serve(guideFlow, undefined, simulatedRun);
    view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    expect(testCalls(fetchMock, guideFlow)).toBe(0);

    fireEvent.click(testTab());
    expect(
      await screen.findByRole("heading", { level: 2, name: "Test this flow on mock data" }),
    ).toBeInTheDocument();
    expect(nav.replace).toHaveBeenCalledWith("/flows/flow?tab=test", { scroll: false });
    await waitFor(() => expect(testCalls(fetchMock, guideFlow)).toBe(1));
    expect(await screen.findByText("All 2 test cases passed.")).toBeInTheDocument();
  });

  it("the header See the test button selects the Test tab for a failing run", async () => {
    const flow = { ...readyFlow, latestTestRun: bugSummary };
    serve(flow, undefined, bugRun);
    view(flow);
    fireEvent.click(await screen.findByRole("button", { name: "See the test" }));
    await waitFor(() => expect(testTab()).toHaveAttribute("aria-selected", "true"));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Test this flow on mock data" }),
    ).toBeInTheDocument();
    expect(nav.replace).toHaveBeenCalledWith("/flows/flow?tab=test", { scroll: false });
  });

  it("a passing run has no See the test button", async () => {
    const flow = { ...readyFlow, latestTestRun: simulatedSummary };
    serve(flow);
    view(flow);
    await screen.findByTestId("flow-level");
    expect(screen.queryByRole("button", { name: "See the test" })).not.toBeInTheDocument();
  });

  it("shows the load error and Try again when the test request fails", async () => {
    nav.search = "tab=test";
    serve(guideFlow, undefined, "error");
    view(guideFlow);
    expect(await screen.findByText("Could not load the test result.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("the Test tab and the Setup guide tab swap cleanly", async () => {
    serve(guideFlow, undefined, simulatedRun);
    view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    fireEvent.click(testTab());
    await screen.findByRole("heading", { level: 2, name: "Test this flow on mock data" });
    expect(screen.queryByRole("region", { name: "Flow canvas" })).not.toBeInTheDocument();

    fireEvent.click(setupTab());
    expect(screen.getByRole("heading", { level: 2, name: "Set up this flow in n8n" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Test this flow on mock data" })).not.toBeInTheDocument();
  });
});

describe("FlowView: Test tab replay (Phase 4b, OC-24)", () => {
  const testTab = () => screen.getByRole("tab", { name: "Test" });
  const overviewTab = () => screen.getByRole("tab", { name: "Overview" });

  it("the Test tab panel is full width and holds the replay section", async () => {
    nav.search = "tab=test";
    serve(guideFlow, undefined, simulatedRun);
    view(guideFlow);
    expect(await screen.findByRole("heading", { level: 3, name: "Replay of the test run" })).toBeInTheDocument();
    const panel = document.getElementById("flow-panel-test")!;
    expect(panel).not.toHaveClass("max-w-3xl");
    expect(panel.querySelector("[data-test-section='summary']")).toHaveClass("max-w-3xl");
    expect(panel.querySelector("[data-test-section='replay']")).not.toHaveClass("max-w-3xl");
    expect(within(panel).getByRole("region", { name: "Flow canvas" })).toBeInTheDocument();
  });

  it("leaving the Test tab unmounts the replay", async () => {
    serve(guideFlow, undefined, simulatedRun);
    view(guideFlow);
    await screen.findByRole("region", { name: "Flow canvas" });
    fireEvent.click(testTab());
    expect(await screen.findByRole("toolbar", { name: "Replay controls" })).toBeInTheDocument();
    fireEvent.click(overviewTab());
    expect(screen.queryByRole("toolbar", { name: "Replay controls" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 3, name: "Replay of the test run" })).not.toBeInTheDocument();
  });
});

describe("FlowView: header level block (Phase 4, D-106/D-108)", () => {
  const levelBlock = () => screen.findByTestId("flow-level");

  it("a simulated run shows Simulated and the required sentence", async () => {
    const flow = { ...readyFlow, latestTestRun: simulatedSummary };
    serve(flow);
    view(flow);
    const level = within(await levelBlock());
    expect(level.getByText("Simulated")).toHaveAttribute("data-level", "simulated");
    expect(
      level.getByText(
        "Every step passed with sample data in Flow Motion. Last step: add your credentials in n8n and run it once to go live.",
      ),
    ).toBeInTheDocument();
    expect(level.getByText("Compatible with n8n 1.74")).toBeInTheDocument();
  });

  it("a passing Valid run with partial coverage says some branches were not tested", async () => {
    const flow = { ...readyFlow, latestTestRun: partialSummary };
    serve(flow);
    view(flow);
    const level = within(await levelBlock());
    expect(level.getByText("Valid")).toHaveAttribute("data-level", "valid");
    expect(
      level.getByText(
        "Passed Flow Motion's structure checks and its test on mock data. Some branches were not tested.",
      ),
    ).toBeInTheDocument();
  });

  it("a failing run keeps Valid and says the last test found problems", async () => {
    const flow = { ...readyFlow, latestTestRun: bugSummary };
    serve(flow);
    view(flow);
    const level = within(await levelBlock());
    expect(level.getByText("Valid")).toHaveAttribute("data-level", "valid");
    expect(
      level.getByText("Passed Flow Motion's structure checks. The last test on mock data found problems."),
    ).toBeInTheDocument();
  });

  it.each([
    ["limit", limitSummary],
    ["internal", internalSummary],
  ] as const)("a run error (%s) says the test could not finish", async (_error, summary) => {
    const flow = { ...readyFlow, latestTestRun: summary };
    serve(flow);
    view(flow);
    const level = within(await levelBlock());
    expect(level.getByText("Valid")).toHaveAttribute("data-level", "valid");
    expect(
      level.getByText("Passed Flow Motion's structure checks. The last test on mock data could not finish."),
    ).toBeInTheDocument();
  });
});
