import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { PlatformPickerDialog } from "@/features/platforms/components/platform-picker-dialog";
import { fail, mockFetch, ok, renderWithQuery } from "@/features/test-utils/render";
import type { PlatformId } from "@/schemas/platform";

const projectId = "0b6a2c1e-1111-4a1a-9c1a-000000000001";
const analysisId = "5c1d8e2f-3333-4c3c-8e3c-000000000099";
const key = `fm:platform:${projectId}`;
const analyzeUrl = `/api/projects/${projectId}/analyze`;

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

const onClose = vi.fn();

function Harness({ initialPlatform }: { initialPlatform?: PlatformId }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open chooser
      </button>
      <PlatformPickerDialog
        projectId={projectId}
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) onClose();
        }}
        initialPlatform={initialPlatform}
      />
    </>
  );
}

function serveAnalyze(respond: () => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }> = () =>
  ok({ analysisId }, 202)) {
  return mockFetch([{ method: "POST", match: (u) => u === analyzeUrl, respond }]);
}

const analyzeCalls = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.filter(([u, init]) => u === analyzeUrl && init?.method === "POST");

const radio = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });

describe("PlatformPickerDialog (Phase 5a, OC-25)", () => {
  it("title, description, and four cards in PLATFORM_IDS order with exact copy and badges", () => {
    serveAnalyze();
    renderWithQuery(<Harness />);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Choose a platform")).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Flow Motion suggests only automations that can be built on the platform you choose. You choose each time you analyze.",
      ),
    ).toBeInTheDocument();
    const group = screen.getByRole("radiogroup", { name: "Automation platform" });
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
      } else {
        expect(within(card).queryByText("Coming soon")).not.toBeInTheDocument();
        expect(card).not.toHaveAttribute("aria-disabled");
      }
    });
    expect(screen.getByRole("button", { name: "Analyze for n8n" })).toBeEnabled();
  });

  it("nothing stored: n8n preselected and the only card in the tab order", () => {
    serveAnalyze();
    renderWithQuery(<Harness />);
    expect(radio("n8n")).toHaveAttribute("aria-checked", "true");
    expect(radio("n8n")).toHaveAttribute("tabindex", "0");
    for (const name of ["Make", "Activepieces", "Zapier"]) {
      expect(radio(name)).toHaveAttribute("aria-checked", "false");
      expect(radio(name)).toHaveAttribute("tabindex", "-1");
    }
  });

  it.each(["n8n", "make", "garbage"])("stored %j: n8n preselected", (value) => {
    window.localStorage.setItem(key, value);
    serveAnalyze();
    renderWithQuery(<Harness />);
    expect(radio("n8n")).toHaveAttribute("aria-checked", "true");
    expect(radio("Make")).toHaveAttribute("aria-checked", "false");
  });

  it("Retry with a coming-soon analysis platform falls back to n8n", () => {
    serveAnalyze();
    renderWithQuery(<Harness initialPlatform="make" />);
    expect(radio("n8n")).toHaveAttribute("aria-checked", "true");
  });

  it("coming-soon cards cannot be selected by click, Enter, Space, or arrow keys", () => {
    serveAnalyze();
    renderWithQuery(<Harness />);
    for (const name of ["Make", "Activepieces", "Zapier"]) {
      fireEvent.click(radio(name));
      fireEvent.keyDown(radio(name), { key: "Enter" });
      fireEvent.keyDown(radio(name), { key: " " });
      expect(radio(name)).toHaveAttribute("aria-checked", "false");
    }
    for (const arrow of ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"]) {
      fireEvent.keyDown(radio("n8n"), { key: arrow });
      expect(radio("n8n")).toHaveAttribute("aria-checked", "true");
      expect(radio("n8n")).toHaveFocus();
    }
    expect(screen.getAllByRole("radio", { checked: true })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Analyze for n8n" })).toBeInTheDocument();
  });

  it("Analyze for n8n posts once with {\"platform\":\"n8n\"}; storage written only after 202; then navigates", async () => {
    let release: (value: { status: number; body: unknown }) => void = () => {};
    const fetchMock = serveAnalyze(() => new Promise((resolve) => (release = resolve)));
    renderWithQuery(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Analyze for n8n" }));
    expect(await screen.findByRole("button", { name: "Starting…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await waitFor(() => expect(analyzeCalls(fetchMock)).toHaveLength(1));
    expect(window.localStorage.getItem(key)).toBeNull();
    release(ok({ analysisId }, 202));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/projects/${projectId}/analysis/${analysisId}`));
    expect(window.localStorage.getItem(key)).toBe("n8n");
    const calls = analyzeCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(calls[0]![1]?.body).toBe('{"platform":"n8n"}');
    expect(onClose).toHaveBeenCalled();
  });

  it("Cancel closes without a request", async () => {
    const fetchMock = serveAnalyze();
    renderWithQuery(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(analyzeCalls(fetchMock)).toHaveLength(0);
  });

  it("Esc closes without a request", async () => {
    const fetchMock = serveAnalyze();
    renderWithQuery(<Harness />);
    fireEvent.keyDown(radio("n8n"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(analyzeCalls(fetchMock)).toHaveLength(0);
  });

  it("a throwing localStorage changes nothing visible and the analysis still starts", async () => {
    const getItem = spyStorage("getItem", () => {
      throw new Error("blocked");
    });
    const setItem = spyStorage("setItem", () => {
      throw new Error("blocked");
    });
    const fetchMock = serveAnalyze();
    renderWithQuery(<Harness />);
    expect(radio("n8n")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Analyze for n8n" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/projects/${projectId}/analysis/${analysisId}`));
    expect(analyzeCalls(fetchMock)).toHaveLength(1);
    expect(getItem).toHaveBeenCalled();
    expect(setItem).toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["VALIDATION_ERROR", 400, "Make is coming soon. Choose an available platform."],
    ["DAILY_CAP_REACHED", 429, "Daily limit reached (10 analyses per day). It resets at 00:00 UTC."],
    ["RATE_LIMITED", 429, "Too many requests, try again in a minute"],
  ] as const)("%s shows inline in the dialog with today's copy; nothing stored", async (code, status, text) => {
    serveAnalyze(() => fail(code, "Make is coming soon. Choose an available platform.", status));
    renderWithQuery(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Analyze for n8n" }));
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(key)).toBeNull();
    expect(screen.getByRole("button", { name: "Analyze for n8n" })).toBeEnabled();
  });

  it("GITHUB_REFRESH_REQUIRED shows the refresh notice and action inside the dialog", async () => {
    serveAnalyze(() => fail("GITHUB_REFRESH_REQUIRED", "Refresh repository access to continue.", 403));
    renderWithQuery(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Analyze for n8n" }));
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByRole("link", { name: "Refresh repository access" })).toHaveAttribute(
      "href",
      "/api/github/authorize",
    );
  });

  it("server text is rendered as plain text", async () => {
    serveAnalyze(() => fail("VALIDATION_ERROR", "<b>Choose a platform.</b>", 400));
    renderWithQuery(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Analyze for n8n" }));
    expect(await screen.findByText("<b>Choose a platform.</b>")).toBeInTheDocument();
    expect(screen.getByRole("dialog").querySelector("b")).toBeNull();
  });

  it("re-opening clears the previous error and reads storage again", async () => {
    serveAnalyze(() => fail("RATE_LIMITED", "slow down", 429));
    renderWithQuery(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Analyze for n8n" }));
    expect(await screen.findByText("Too many requests, try again in a minute")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const getItem = spyStorage("getItem", () => "n8n");
    fireEvent.click(screen.getByRole("button", { name: "Open chooser" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(getItem).toHaveBeenCalledWith(key);
    expect(screen.queryByText("Too many requests, try again in a minute")).not.toBeInTheDocument();
  });
});
