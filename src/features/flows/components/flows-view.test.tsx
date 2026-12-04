import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FlowsView } from "@/features/flows/components/flows-view";
import { flowId, flowSummaries, platformPairSummaries, testFlowSummaries } from "@/features/flows/fixtures";
import type { FlowSummary } from "@/features/flows/schemas";
import { formatDate } from "@/hooks/use-format-date";
import { fail, mockFetch, ok, renderWithQuery } from "@/features/test-utils/render";

afterEach(() => vi.unstubAllGlobals());

const isFlows = (u: string) => u === "/api/flows";
const row = (id: string) => document.querySelector(`[data-flow="${id}"]`) as HTMLElement;
const flowLinks = () => Array.from(document.querySelectorAll("[data-flow]"));
const many = (n: number): FlowSummary[] =>
  Array.from({ length: n }, (_, i) => ({ ...flowSummaries[1]!, id: flowId(200 + i) }));

describe("FlowsView (design.md Flows page, D-61)", () => {
  it("shows the exact heading and subheading", () => {
    mockFetch([{ match: isFlows, respond: () => new Promise(() => {}) }]);
    renderWithQuery(<FlowsView />);
    expect(screen.getByRole("heading", { level: 1, name: "Flows" })).toBeInTheDocument();
    expect(screen.getByText("Every flow you have generated, newest first.")).toBeInTheDocument();
  });

  it("shows row skeletons while loading", () => {
    mockFetch([{ match: isFlows, respond: () => new Promise(() => {}) }]);
    renderWithQuery(<FlowsView />);
    expect(screen.getByRole("status", { name: "Loading flows" })).toHaveAttribute("aria-busy", "true");
  });

  it("renders one row per flow with name, mono repo, status, date, and href", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: flowSummaries }) }]);
    renderWithQuery(<FlowsView />);
    await waitFor(() => expect(flowLinks()).toHaveLength(flowSummaries.length));
    const labels: Record<FlowSummary["status"], string> = { generating: "Generating", ready: "Ready", failed: "Failed" };
    for (const flow of flowSummaries) {
      const link = row(flow.id);
      expect(link).toHaveAttribute("href", `/flows/${encodeURIComponent(flow.id)}`);
      const r = within(link);
      expect(r.getByText(flow.name)).toBeInTheDocument();
      expect(r.getByText(flow.repoFullName)).toHaveClass("font-mono");
      expect(r.getByText(labels[flow.status])).toBeInTheDocument();
      expect(link.querySelector(`[data-status="${flow.status}"] svg`)).not.toBeNull();
      expect(r.getByText(formatDate(flow.createdAt))).toBeInTheDocument();
    }
    expect(screen.queryByText("Showing your 20 most recent flows.")).toBeNull();
  });

  it("the flow name can shrink and still truncates (R3c-2)", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: flowSummaries }) }]);
    renderWithQuery(<FlowsView />);
    await waitFor(() => expect(flowLinks()).toHaveLength(flowSummaries.length));
    for (const flow of flowSummaries) {
      expect(within(row(flow.id)).getByText(flow.name)).toHaveClass("min-w-0", "max-w-full", "truncate");
    }
  });

  it("shows the category badge on every row and the size badge only for ready flows", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: flowSummaries }) }]);
    renderWithQuery(<FlowsView />);
    await waitFor(() => expect(flowLinks()).toHaveLength(flowSummaries.length));
    const labels: Record<FlowSummary["status"], string> = { generating: "Generating", ready: "Ready", failed: "Failed" };
    for (const flow of flowSummaries) {
      const link = row(flow.id);
      const r = within(link);
      expect(link.querySelector(`[data-category="${flow.category}"]`)).not.toBeNull();
      if (flow.size === null) {
        expect(link.querySelector("[data-size]")).toBeNull();
      } else {
        expect(link.querySelector(`[data-size="${flow.size}"]`)).not.toBeNull();
      }
      expect(r.getByText(labels[flow.status])).toBeInTheDocument();
    }
    const ready = row(flowSummaries[1]!.id);
    expect(within(ready).getByText("Notifications and alerts")).toHaveAttribute("data-category", "notifications");
    expect(within(ready).getByText("Advanced")).toHaveAttribute("data-size", "advanced");
  });

  it("shows the level tag and the Test found problems tag on ready rows (Phase 4)", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: testFlowSummaries }) }]);
    renderWithQuery(<FlowsView />);
    await waitFor(() => expect(flowLinks()).toHaveLength(testFlowSummaries.length));

    const [problems, partial, simulated, noRun, generating] = testFlowSummaries;
    expect(row(problems!.id).querySelector('[data-level="valid"]')).not.toBeNull();
    expect(row(problems!.id).querySelector("[data-test-problems]")).not.toBeNull();
    expect(within(row(problems!.id)).getByText("Valid")).toHaveAttribute("data-level", "valid");
    expect(within(row(problems!.id)).getByText("Test found problems")).toBeInTheDocument();

    expect(row(partial!.id).querySelector('[data-level="valid"]')).not.toBeNull();
    expect(row(partial!.id).querySelector("[data-test-problems]")).toBeNull();

    expect(row(simulated!.id).querySelector('[data-level="simulated"]')).not.toBeNull();
    expect(within(row(simulated!.id)).getByText("Simulated")).toHaveAttribute("data-level", "simulated");
    expect(row(simulated!.id).querySelector("[data-test-problems]")).toBeNull();

    // A ready flow with no run yet still reads Valid ("otherwise Valid").
    expect(row(noRun!.id).querySelector('[data-level="valid"]')).not.toBeNull();
    expect(row(noRun!.id).querySelector("[data-test-problems]")).toBeNull();

    expect(row(generating!.id).querySelector("[data-level]")).toBeNull();
    expect(row(generating!.id).querySelector("[data-test-problems]")).toBeNull();
  });

  it("an error envelope shows Could not load flows and Try again refetches", async () => {
    let calls = 0;
    const fetchMock = mockFetch([
      {
        match: isFlows,
        respond: () => (calls++ === 0 ? fail("INTERNAL", "boom", 500) : ok({ flows: flowSummaries })),
      },
    ]);
    renderWithQuery(<FlowsView />);
    expect(await screen.findByText("Could not load flows")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(flowLinks()).toHaveLength(flowSummaries.length));
    expect(fetchMock.mock.calls.filter(([u]) => u === "/api/flows")).toHaveLength(2);
  });

  it("an empty list shows No flows yet with a Go to dashboard link", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: [] }) }]);
    renderWithQuery(<FlowsView />);
    expect(await screen.findByText("No flows yet")).toBeInTheDocument();
    expect(screen.getByText("Generated flows will appear here once a project has been analyzed.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to dashboard" })).toHaveAttribute("href", "/dashboard");
  });

  it("shows the 20-row note when exactly 20 flows are returned", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: many(20) }) }]);
    renderWithQuery(<FlowsView />);
    expect(await screen.findByText("Showing your 20 most recent flows.")).toHaveClass("text-muted-foreground");
    expect(flowLinks()).toHaveLength(20);
  });

  it("does not show the note for 19 flows", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: many(19) }) }]);
    renderWithQuery(<FlowsView />);
    await waitFor(() => expect(flowLinks()).toHaveLength(19));
    expect(screen.queryByText("Showing your 20 most recent flows.")).toBeNull();
  });

  it("keeps server text literal (no HTML)", async () => {
    const evil: FlowSummary = {
      ...flowSummaries[1]!,
      id: flowId(99),
      name: "<img src=x onerror=alert(1)>",
      repoFullName: "<b>acme</b>/web",
    };
    mockFetch([{ match: isFlows, respond: () => ok({ flows: [evil] }) }]);
    renderWithQuery(<FlowsView />);
    expect(await screen.findByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(screen.getByText("<b>acme</b>/web")).toBeInTheDocument();
    expect(row(evil.id).querySelector("img, b")).toBeNull();
  });
});

describe("FlowsView: platform tag (Phase 5a, OC-27, D-131)", () => {
  it("every row shows the n8n tag after the flow name and before the category badge", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: flowSummaries }) }]);
    renderWithQuery(<FlowsView />);
    await waitFor(() => expect(document.querySelectorAll("[data-flow]")).toHaveLength(flowSummaries.length));
    for (const flow of flowSummaries) {
      const link = row(flow.id);
      const tag = link.querySelector("[data-platform-tag]") as HTMLElement;
      expect(tag).toHaveAttribute("data-platform-tag", "n8n");
      expect(tag.textContent).toBe("Platform: n8n");
      const name = within(link).getByText(flow.name);
      expect(name.nextElementSibling).toBe(tag);
      expect(tag.nextElementSibling).toHaveAttribute("data-category", flow.category);
    }
  });

  it("two flows with the same name, one n8n and one make, each show their own tag", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: platformPairSummaries }) }]);
    renderWithQuery(<FlowsView />);
    await waitFor(() => expect(document.querySelectorAll("[data-flow]")).toHaveLength(2));
    const [first, second] = platformPairSummaries;
    expect(first!.name).toBe(second!.name);
    expect(row(first!.id).querySelector("[data-platform-tag]")?.textContent).toBe("Platform: n8n");
    expect(row(second!.id).querySelector("[data-platform-tag]")?.textContent).toBe("Platform: Make");
  });
});
