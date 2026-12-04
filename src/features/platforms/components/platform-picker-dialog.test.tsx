import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { RecommendationsList } from "@/features/analysis/components/recommendations-list";
import { doneRecommendations } from "@/features/analysis/fixtures";
import type { Recommendation } from "@/features/analysis/schemas";
import { flowId } from "@/features/flows/fixtures";
import { PlatformPickerDialog } from "@/features/platforms/components/platform-picker-dialog";
import { mockFetch, ok, renderWithQuery } from "@/features/test-utils/render";
import type { LivePlatformId } from "@/schemas/platform";

const projectId = "0b6a2c1e-1111-4a1a-9c1a-000000000001";
const key = `fm:platform:${projectId}`;
const GENERATE_URL = "/api/recommendations/generate";

afterEach(() => {
  storageSpies.splice(0).forEach((spy) => spy.mockRestore());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  push.mockReset();
  window.localStorage.clear();
});

// happy-dom's localStorage does not route through Storage.prototype: spy on the
// instance and restore by hand after each test.
const storageSpies: Array<{ mockRestore: () => void }> = [];
function spyStorage(method: "getItem" | "setItem", impl: (...args: string[]) => string | null | void) {
  const spy = vi.spyOn(window.localStorage, method).mockImplementation(impl as never);
  storageSpies.push(spy);
  return spy;
}

const base = doneRecommendations[0]!;
const rec = (overrides: Partial<Recommendation> = {}): Recommendation => ({ ...base, ...overrides });

const unsupportedN8n: Recommendation["platformSupport"] = [
  { platform: "n8n", supported: false, reason: "Needs branching" },
  { platform: "make", supported: false, reason: "Coming soon" },
  { platform: "activepieces", supported: false, reason: "Coming soon" },
  { platform: "zapier", supported: false, reason: "Coming soon" },
];

function serveGenerate() {
  return mockFetch([{ method: "POST", match: (u) => u === GENERATE_URL, respond: () => ok({ flowIds: [flowId(7)] }, 202) }]);
}

const posts = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.filter(([u, init]) => u === GENERATE_URL && init?.method === "POST");

/** Renders the card and opens the pop-up with "Generate flow". */
async function openFromCard(recommendation: Recommendation = rec()) {
  renderWithQuery(
    <RecommendationsList recommendations={[recommendation]} projectId={projectId} analysisCommitSha={null} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Generate flow" }));
  return screen.findByRole("dialog");
}

const radio = (dialog: HTMLElement, name: string) => within(dialog).getByRole("radio", { name: new RegExp(`^${name}`) });

describe("Generate platform pop-up (Phase 5a, OC-26)", () => {
  it("title, description, and four cards in PLATFORM_IDS order with exact copy and badges", async () => {
    serveGenerate();
    const dialog = await openFromCard();
    expect(within(dialog).getByText("Choose a platform")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Choose where this automation will be built. Platforms that can't build it show why."),
    ).toBeInTheDocument();
    const group = within(dialog).getByRole("radiogroup", { name: "Automation platform" });
    const cards = within(group).getAllByRole("radio");
    expect(cards.map((c) => c.getAttribute("data-platform"))).toEqual(["n8n", "make", "activepieces", "zapier"]);
    const expected = [
      ["n8n", "Open-source workflow automation. You download a JSON file and import it into n8n.", false],
      ["Make", "Visual automation scenarios. You will import a blueprint file into Make.", true],
      ["Activepieces", "Open-source automation. You will import a JSON file into Activepieces.", true],
      ["Zapier", "Zaps you build step by step in Zapier with Flow Motion's guide. No file to import.", true],
    ] as const;
    expected.forEach(([label, description, soon], i) => {
      const card = cards[i]!;
      expect(within(card).getByText(label)).toBeInTheDocument();
      expect(within(card).getByText(description)).toBeInTheDocument();
      if (soon) {
        expect(within(card).getByText("Coming soon")).toBeInTheDocument();
        expect(card).toHaveAttribute("aria-disabled", "true");
        // The "Coming soon" reason is not repeated as a line.
        expect(within(card).getAllByText("Coming soon")).toHaveLength(1);
      } else {
        expect(within(card).queryByText("Coming soon")).not.toBeInTheDocument();
        expect(card).not.toHaveAttribute("aria-disabled");
      }
    });
    expect(within(dialog).getByRole("button", { name: "Generate for n8n" })).toBeEnabled();
    expect(within(dialog).queryByTestId("platform-none-selectable")).not.toBeInTheDocument();
  });

  it.each([null, "n8n", "make", "garbage"])("stored %j: n8n preselected and the only card in the tab order", async (value) => {
    if (value !== null) window.localStorage.setItem(key, value);
    serveGenerate();
    const dialog = await openFromCard();
    expect(radio(dialog, "n8n")).toHaveAttribute("aria-checked", "true");
    expect(radio(dialog, "n8n")).toHaveAttribute("tabindex", "0");
    for (const name of ["Make", "Activepieces", "Zapier"]) {
      expect(radio(dialog, name)).toHaveAttribute("aria-checked", "false");
      expect(radio(dialog, name)).toHaveAttribute("tabindex", "-1");
    }
  });

  it("throwing localStorage (getItem and setItem) changes nothing visible", async () => {
    spyStorage("getItem", () => {
      throw new Error("blocked");
    });
    spyStorage("setItem", () => {
      throw new Error("blocked");
    });
    const fetchMock = serveGenerate();
    const dialog = await openFromCard();
    expect(radio(dialog, "n8n")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(dialog).getByRole("button", { name: "Generate for n8n" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/flows/${flowId(7)}`));
    expect(posts(fetchMock)).toHaveLength(1);
  });

  it("coming-soon cards cannot be selected by click, Enter / Space, or arrow keys", async () => {
    serveGenerate();
    const dialog = await openFromCard();
    for (const name of ["Make", "Activepieces", "Zapier"]) {
      const card = radio(dialog, name);
      fireEvent.click(card);
      fireEvent.keyDown(card, { key: "Enter" });
      fireEvent.keyDown(card, { key: " " });
      expect(card).toHaveAttribute("aria-checked", "false");
    }
    const n8n = radio(dialog, "n8n");
    for (const arrow of ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"]) {
      fireEvent.keyDown(n8n, { key: arrow });
      expect(n8n).toHaveAttribute("aria-checked", "true");
    }
    expect(within(dialog).getByRole("button", { name: "Generate for n8n" })).toBeEnabled();
  });

  it("n8n unsupported: aria-disabled with its reason, nothing selected, primary disabled, and the none line", async () => {
    const fetchMock = serveGenerate();
    const dialog = await openFromCard(rec({ platformSupport: unsupportedN8n }));
    const n8n = radio(dialog, "n8n");
    expect(n8n).toHaveAttribute("aria-disabled", "true");
    expect(n8n).toHaveAttribute("data-state", "unsupported");
    expect(within(n8n).getByText("Not available")).toBeInTheDocument();
    const reason = within(n8n).getByText("Needs branching");
    expect(n8n.getAttribute("aria-describedby")).toBe(reason.id);
    expect(n8n).toHaveAccessibleDescription("Needs branching");
    fireEvent.click(n8n);
    fireEvent.keyDown(n8n, { key: "Enter" });
    fireEvent.keyDown(n8n, { key: " " });
    fireEvent.keyDown(n8n, { key: "ArrowDown" });
    fireEvent.keyDown(n8n, { key: "ArrowUp" });
    for (const card of within(dialog).getAllByRole("radio")) {
      expect(card).toHaveAttribute("aria-checked", "false");
    }
    expect(within(dialog).getByText("No available platform can build this automation yet.")).toBeInTheDocument();
    const primary = within(dialog).getByRole("button", { name: "Generate flow" });
    expect(primary).toBeDisabled();
    fireEvent.click(primary);
    expect(posts(fetchMock)).toHaveLength(0);
  });

  it("Cancel closes without a request", async () => {
    const fetchMock = serveGenerate();
    const dialog = await openFromCard();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posts(fetchMock)).toHaveLength(0);
    expect(window.localStorage.getItem(key)).toBeNull();
  });
});

/** Direct harness for states the card cannot reach while n8n is the only live platform. */
function Harness({
  flows,
  platformSupport = base.platformSupport,
  onGenerate = () => {},
}: {
  flows: Recommendation["flows"];
  platformSupport?: Recommendation["platformSupport"];
  onGenerate?: (platform: LivePlatformId) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <PlatformPickerDialog
      projectId={projectId}
      recommendationId={base.id}
      platformSupport={platformSupport}
      flows={flows}
      open={open}
      onOpenChange={setOpen}
      onGenerate={onGenerate}
      pending={false}
      error={null}
    />
  );
}

describe("Generate pop-up: already generated (D-131, D-133)", () => {
  it.each(["generating", "ready"] as const)(
    "n8n %s: Already generated, aria-disabled, never preselected, skipped by arrows; the all-generated line",
    (status) => {
      window.localStorage.setItem(key, "n8n");
      const onGenerate = vi.fn();
      renderWithQuery(<Harness flows={[{ platform: "n8n", flowId: flowId(1), status }]} onGenerate={onGenerate} />);
      const dialog = screen.getByRole("dialog");
      const n8n = radio(dialog, "n8n");
      expect(n8n).toHaveAttribute("aria-disabled", "true");
      expect(n8n).toHaveAttribute("aria-checked", "false");
      expect(within(n8n).getByText("Already generated")).toBeInTheDocument();
      expect(n8n).not.toHaveAttribute("aria-describedby");
      fireEvent.click(n8n);
      fireEvent.keyDown(n8n, { key: "ArrowDown" });
      fireEvent.keyDown(n8n, { key: "Enter" });
      expect(n8n).toHaveAttribute("aria-checked", "false");
      expect(
        within(dialog).getByText("Every available platform already has a flow for this automation."),
      ).toBeInTheDocument();
      const primary = within(dialog).getByRole("button", { name: "Generate flow" });
      expect(primary).toBeDisabled();
      fireEvent.click(primary);
      expect(onGenerate).not.toHaveBeenCalled();
    },
  );

  it("n8n failed: selectable and preselected", () => {
    const onGenerate = vi.fn();
    renderWithQuery(
      <Harness flows={[{ platform: "n8n", flowId: flowId(1), status: "failed" }]} onGenerate={onGenerate} />,
    );
    const dialog = screen.getByRole("dialog");
    expect(radio(dialog, "n8n")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(dialog).getByRole("button", { name: "Generate for n8n" }));
    expect(onGenerate).toHaveBeenCalledWith("n8n");
  });
});
