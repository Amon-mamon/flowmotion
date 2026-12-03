import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SetupGuide } from "@/features/flows/components/setup-guide";
import { readySetupGuide, scheduleSetupGuide } from "@/features/flows/fixtures";
import {
  resetSetupProgress,
  setupProgressKey,
  useSetupProgress,
  writeSetupProgress,
} from "@/features/flows/setup-progress";
import type { SetupGuide as SetupGuideData } from "@/schemas/services";
import { renderWithQuery } from "@/features/test-utils/render";

const flowId = "setup-guide-test";
const key = setupProgressKey(flowId, "1");
const scheduleIds = scheduleSetupGuide.sections.flatMap((section) => section.steps.map((step) => step.id));

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  resetSetupProgress(key);
});

function Harness({
  guide = scheduleSetupGuide,
  mode = "full",
  onOpenFullGuide,
}: {
  guide?: SetupGuideData;
  mode?: "full" | "compact";
  onOpenFullGuide?: () => void;
}) {
  const progress = useSetupProgress(flowId, guide);
  return (
    <SetupGuide
      guide={guide}
      progress={progress}
      readiness={{ level: "ready", usesExisting: [], extraSetup: [], newServices: [] }}
      mode={mode}
      onOpenFullGuide={onOpenFullGuide}
    />
  );
}

const show = (element: { closest: (selector: string) => HTMLElement | null }) =>
  element.closest("li") as HTMLElement;

describe("SetupGuide (design.md Phase 3d, D-96, D-97)", () => {
  it("shows the summary card, the readiness line, the progress, and the sections", () => {
    renderWithQuery(<Harness />);

    expect(screen.getByRole("heading", { level: 2, name: "Set up this flow in n8n" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Follow these steps after you download the file. Flow Motion wrote them for the services this flow uses; it does not do them for you.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("No new account needed.")).toBeInTheDocument();
    expect(screen.getByText("0 of 5 steps done")).toBeInTheDocument();
    expect(screen.getByText("Your progress is saved in this browser only.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset progress" })).not.toBeInTheDocument();

    const bar = screen.getByRole("progressbar", { name: "Setup progress" });
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "5");
    expect(bar).toHaveAttribute("aria-valuenow", "0");

    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(["Import the file into n8n", "Check the schedule", "Test it and turn it on"]);
  });

  it("renders the used-by line, the evidence tags, and the intro in full mode only", () => {
    renderWithQuery(<Harness guide={readySetupGuide} />);

    const smtp = show(screen.getByRole("heading", { level: 3, name: "Connect Email (SMTP)" }));
    expect(within(smtp).getByText("Used by Send receipt")).toBeInTheDocument();
    expect(within(smtp).getByText("Found in your code:")).toBeInTheDocument();
    expect(within(smtp).getByText("resend")).toBeInTheDocument();
    expect(within(smtp).getByText("RESEND_API_KEY")).toBeInTheDocument();
    expect(
      within(smtp).getByText(
        "Your app already uses Email (SMTP) via Resend. Reuse its existing settings; no new account needed.",
      ),
    ).toBeInTheDocument();

    expect(screen.getByText("Already in your app")).toBeInTheDocument();
    expect(screen.getByText("New service")).toBeInTheDocument();
    expect(screen.getByText("Extra steps")).toBeInTheDocument();
    expect(screen.getByText("0 of 22 steps done")).toBeInTheDocument();
    expect(screen.getAllByText("Official guides").length).toBeGreaterThan(0);
  });

  it("omits the used-by part when the section has no nodes", () => {
    renderWithQuery(<Harness guide={readySetupGuide} />);
    const ownApi = show(screen.getByRole("heading", { level: 3, name: "Connect your app's API" }));
    expect(ownApi.textContent).not.toContain("Used by");
  });

  it("ticking a step updates the copy, the bar, the section count, and storage", () => {
    renderWithQuery(<Harness />);

    fireEvent.click(screen.getByRole("checkbox", { name: /Download the file with Review before export/ }));

    expect(screen.getByText("1 of 5 steps done")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Setup progress" })).toHaveAttribute(
      "aria-valuenow",
      "1",
    );
    const importSection = show(screen.getByRole("heading", { level: 3, name: "Import the file into n8n" }));
    expect(within(importSection).getByText("1 of 2")).toBeInTheDocument();
    expect(window.localStorage.getItem(key)).toBe(JSON.stringify([scheduleIds[0]]));
    expect(screen.getByRole("button", { name: "Reset progress" })).toBeInTheDocument();
  });

  it("reload keeps progress and Reset progress clears it", () => {
    writeSetupProgress(key, [scheduleIds[0]!, scheduleIds[1]!]);
    const first = renderWithQuery(<Harness />);
    expect(screen.getByText("2 of 5 steps done")).toBeInTheDocument();
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    first.unmount();

    renderWithQuery(<Harness />);
    expect(screen.getByText("2 of 5 steps done")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset progress" }));
    expect(screen.getByText("0 of 5 steps done")).toBeInTheDocument();
    expect(window.localStorage.getItem(key)).toBeNull();
  });

  it("shows the all-done copy when every step is ticked", () => {
    writeSetupProgress(key, scheduleIds);
    renderWithQuery(<Harness />);
    expect(screen.getByText("All 5 steps done.")).toBeInTheDocument();
    expect(screen.queryByText("5 of 5 steps done")).not.toBeInTheDocument();
  });

  it("a complete section shows the check tile and starts collapsed", () => {
    writeSetupProgress(key, scheduleIds.slice(0, 2));
    renderWithQuery(<Harness />);

    const importSection = show(screen.getByRole("heading", { level: 3, name: "Import the file into n8n" }));
    expect(within(importSection).getByText("Show steps")).toHaveAttribute("aria-expanded", "false");
    expect(importSection.querySelector("[data-complete='true']")).not.toBeNull();
    expect(importSection.querySelector("#setup-section-0-steps")).toHaveAttribute("hidden");

    const schedule = show(screen.getByRole("heading", { level: 3, name: "Check the schedule" }));
    expect(within(schedule).getByText("Hide steps")).toHaveAttribute("aria-expanded", "true");
    expect(schedule.querySelector("[data-complete]")).toBeNull();
  });

  it("the section header toggles its steps", () => {
    renderWithQuery(<Harness />);
    const schedule = show(screen.getByRole("heading", { level: 3, name: "Check the schedule" }));
    fireEvent.click(within(schedule).getByText("Hide steps"));
    expect(within(schedule).getByText("Show steps")).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(within(schedule).getByText("Show steps"));
    expect(within(schedule).getByText("Hide steps")).toHaveAttribute("aria-expanded", "true");
  });

  it("copies a value and shows Copied, then Copy failed when the clipboard rejects", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithQuery(<Harness guide={readySetupGuide} />);

    const button = screen.getByRole("button", { name: "Copy smtp.resend.com" });
    expect(screen.getByText("smtp.resend.com")).toBeInTheDocument();
    fireEvent.click(button);
    expect(await screen.findByText("Copied")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith("smtp.resend.com");
    // Copying never ticks the step it belongs to.
    expect(screen.getByText("0 of 22 steps done")).toBeInTheDocument();

    const rejected = vi.fn(() => Promise.reject(new Error("nope")));
    Object.defineProperty(navigator, "clipboard", { value: { writeText: rejected }, configurable: true });
    fireEvent.click(screen.getByRole("button", { name: "Copy 465" }));
    expect(await screen.findByText("Copy failed")).toBeInTheDocument();
  });

  it("opens official guides in a new tab with the screen-reader hint", () => {
    renderWithQuery(<Harness guide={readySetupGuide} />);
    const link = screen.getByRole("link", { name: /n8n: SMTP credentials/ });
    expect(link).toHaveAttribute("href", "https://docs.n8n.io/integrations/builtin/credentials/sendemail/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveTextContent("n8n: SMTP credentials (opens in a new tab)");
  });

  it("renders guide text with HTML characters as plain text", () => {
    const guide: SetupGuideData = {
      ...scheduleSetupGuide,
      sections: scheduleSetupGuide.sections.map((section) =>
        section.id === "schedule"
          ? { ...section, steps: [{ ...section.steps[0]!, text: "<b>check the time zone</b>" }] }
          : section,
      ),
    };
    renderWithQuery(<Harness guide={guide} />);
    expect(screen.getByText("<b>check the time zone</b>")).toBeInTheDocument();
    expect(document.querySelector("b")).toBeNull();
  });

  it("compact mode collapses every section, hides the intro, evidence, and links, and offers the full guide", () => {
    const onOpenFullGuide = vi.fn();
    renderWithQuery(<Harness guide={readySetupGuide} mode="compact" onOpenFullGuide={onOpenFullGuide} />);

    expect(screen.queryByRole("heading", { level: 2, name: "Set up this flow in n8n" })).not.toBeInTheDocument();
    expect(screen.getByText("0 of 22 steps done")).toBeInTheDocument();
    // Compact mode sits under the dialog's H3, so section titles are H4 (R3d-7).
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    const smtp = show(screen.getByRole("heading", { level: 4, name: "Connect Email (SMTP)" }));
    expect(within(smtp).getByText("Show steps")).toHaveAttribute("aria-expanded", "false");
    expect(smtp.textContent).not.toContain("Your app already uses Email (SMTP)");
    expect(smtp.textContent).not.toContain("Found in your code:");
    expect(screen.queryByText("Official guides")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open the full setup guide" }));
    expect(onOpenFullGuide).toHaveBeenCalledTimes(1);
  });

  it("uses the credential type icon, so Google Sheets shows the sheet icon (R3d-2)", () => {
    renderWithQuery(<Harness guide={readySetupGuide} />);
    const sheets = show(screen.getByRole("heading", { level: 3, name: "Connect Google Sheets" }));
    expect(sheets.querySelector(".lucide-sheet")).not.toBeNull();
    expect(sheets.querySelector(".lucide-mail")).toBeNull();
  });

  it("styles the step checkbox per design.md, with a visible accent focus ring (R3d-7)", () => {
    renderWithQuery(<Harness />);
    const box = screen.getByRole("checkbox", { name: /Download the file with Review before export/ });
    expect(box).toHaveClass("size-5", "rounded", "border", "border-border-hover", "accent-primary");
    expect(box.className).toContain("focus-visible:outline-2");
    expect(box.className).toContain("focus-visible:outline-primary");
  });

  it("compact mode still ticks steps and shares the progress", async () => {
    renderWithQuery(<Harness mode="compact" />);
    const activate = show(screen.getByRole("heading", { level: 4, name: "Test it and turn it on" }));
    fireEvent.click(within(activate).getByText("Show steps"));
    fireEvent.click(screen.getByRole("checkbox", { name: /Click Execute workflow/ }));
    expect(screen.getByText("1 of 5 steps done")).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem(key)).toBe(JSON.stringify([scheduleIds[3]])));
  });
});
