import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RecentFlows } from "@/features/flows/components/recent-flows";
import { flowId, flowSummaries, platformPairSummaries, testFlowSummaries } from "@/features/flows/fixtures";
import type { FlowSummary } from "@/features/flows/schemas";
import { formatDate } from "@/hooks/use-format-date";
import { fail, mockFetch, ok, renderWithQuery } from "@/features/test-utils/render";

afterEach(() => vi.unstubAllGlobals());

const isFlows = (u: string) => u === "/api/flows";
const row = (id: string) => document.querySelector(`[data-flow="${id}"]`) as HTMLElement;

describe("RecentFlows (design.md Dashboard Recent flows)", () => {
  it("shows row skeletons while loading", () => {
    mockFetch([{ match: isFlows, respond: () => new Promise(() => {}) }]);
    renderWithQuery(<RecentFlows />);
    expect(screen.getByRole("status", { name: "Loading flows" })).toHaveAttribute("aria-busy", "true");
  });

  it("one row per status with exact labels, hrefs, repo in mono, and the created date", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: flowSummaries }) }]);
    renderWithQuery(<RecentFlows />);
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(flowSummaries.length));

    const expected: Record<FlowSummary["status"], string> = {
      generating: "Generating",
      ready: "Ready",
      failed: "Failed",
    };
    const statuses = new Set<string>();
    for (const flow of flowSummaries) {
      const link = row(flow.id);
      expect(link).toHaveAttribute("href", `/flows/${encodeURIComponent(flow.id)}`);
      const r = within(link);
      expect(r.getByText(flow.name)).toBeInTheDocument();
      expect(r.getByText(flow.repoFullName)).toHaveClass("font-mono");
      expect(r.getByText(expected[flow.status])).toBeInTheDocument();
      expect(link.querySelector(`[data-status="${flow.status}"] svg`)).not.toBeNull();
      expect(r.getByText(formatDate(flow.createdAt))).toBeInTheDocument();
      statuses.add(flow.status);
    }
    expect(statuses).toEqual(new Set(["generating", "ready", "failed"]));
  });

  it("shows both badges after the name for a ready flow and no size badge otherwise", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: flowSummaries }) }]);
    renderWithQuery(<RecentFlows />);
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(flowSummaries.length));
    for (const flow of flowSummaries) {
      const link = row(flow.id);
      expect(link.querySelector(`[data-category="${flow.category}"]`)).not.toBeNull();
      if (flow.size === null) expect(link.querySelector("[data-size]")).toBeNull();
      else expect(link.querySelector(`[data-size="${flow.size}"]`)).not.toBeNull();
    }
    const ready = within(row(flowSummaries[1]!.id));
    expect(ready.getByText("Notifications and alerts")).toHaveAttribute("data-category", "notifications");
    expect(ready.getByText("Advanced")).toHaveAttribute("data-size", "advanced");
  });

  it("shows the level tag and the Test found problems tag on ready rows (Phase 4)", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: testFlowSummaries }) }]);
    renderWithQuery(<RecentFlows />);
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(testFlowSummaries.length));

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

  it("an empty list shows No flows yet", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: [] }) }]);
    renderWithQuery(<RecentFlows />);
    expect(await screen.findByText("No flows yet")).toBeInTheDocument();
    expect(
      screen.getByText("Generated flows will appear here once a project has been analyzed."),
    ).toBeInTheDocument();
  });

  it("an error envelope shows Could not load flows and Retry refetches", async () => {
    let calls = 0;
    const fetchMock = mockFetch([
      {
        match: isFlows,
        respond: () => (calls++ === 0 ? fail("INTERNAL", "boom", 500) : ok({ flows: flowSummaries })),
      },
    ]);
    renderWithQuery(<RecentFlows />);
    expect(await screen.findByText("Could not load flows")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(flowSummaries.length));
    expect(fetchMock.mock.calls.filter(([u]) => u === "/api/flows")).toHaveLength(2);
  });

  it("keeps a name containing <script> literal", async () => {
    const evil: FlowSummary = { ...flowSummaries[1]!, id: flowId(99), name: "<script>alert(1)</script>" };
    mockFetch([{ match: isFlows, respond: () => ok({ flows: [evil] }) }]);
    renderWithQuery(<RecentFlows />);
    expect(await screen.findByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(row(evil.id).querySelector("script")).toBeNull();
  });

  it("renders at most 20 rows", async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ ...flowSummaries[1]!, id: flowId(100 + i) }));
    mockFetch([{ match: isFlows, respond: () => ok({ flows: many }) }]);
    renderWithQuery(<RecentFlows />);
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(20));
  });
});

describe("RecentFlows: platform tag (Phase 5a, OC-27, D-131)", () => {
  it("every row shows the n8n tag after the flow name and before the category badge", async () => {
    mockFetch([{ match: isFlows, respond: () => ok({ flows: flowSummaries }) }]);
    renderWithQuery(<RecentFlows />);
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
    renderWithQuery(<RecentFlows />);
    await waitFor(() => expect(document.querySelectorAll("[data-flow]")).toHaveLength(2));
    const [first, second] = platformPairSummaries;
    expect(first!.name).toBe(second!.name);
    expect(row(first!.id).querySelector("[data-platform-tag]")?.textContent).toBe("Platform: n8n");
    expect(row(second!.id).querySelector("[data-platform-tag]")?.textContent).toBe("Platform: Make");
  });
});
