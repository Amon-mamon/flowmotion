import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * R5a-7: with two live platforms (n8n and Make mocked live here), the
 * "none available" line depends on whether ANY platform can be chosen, not on
 * the current selection.
 */
vi.mock("@/schemas/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/schemas/platform")>();
  return {
    ...actual,
    isLivePlatform: (id: string) => id === "n8n" || id === "make",
  };
});

import type { Recommendation } from "@/features/analysis/schemas";
import { flowId } from "@/features/flows/fixtures";
import { PlatformPickerDialog } from "@/features/platforms/components/platform-picker-dialog";

const projectId = "0b6a2c1e-1111-4a1a-9c1a-000000000001";

const support = (n8n: boolean, make: boolean): Recommendation["platformSupport"] => [
  { platform: "n8n", supported: n8n, reason: n8n ? null : "Needs branching" },
  { platform: "make", supported: make, reason: make ? null : "Needs branching" },
  { platform: "activepieces", supported: false, reason: "Coming soon" },
  { platform: "zapier", supported: false, reason: "Coming soon" },
];

// The schema allows only today's live platform ids, so Make is cast for this mocked case.
const makeFlow = { platform: "make", flowId: flowId(8), status: "ready" } as unknown as Recommendation["flows"][number];

function dialog(platformSupport: Recommendation["platformSupport"], flows: Recommendation["flows"]) {
  return (
    <PlatformPickerDialog
      projectId={projectId}
      recommendationId="rec-1"
      platformSupport={platformSupport}
      flows={flows}
      open
      onOpenChange={() => {}}
      onGenerate={() => {}}
      pending={false}
      error={null}
    />
  );
}

afterEach(() => {
  window.localStorage.clear();
});

describe("Generate platform pop-up with two live platforms (R5a-7)", () => {
  it("a selected platform that stops being selectable leaves no selection and no 'none available' line", () => {
    const view = render(dialog(support(true, true), []));
    const pop = screen.getByRole("dialog");
    fireEvent.click(within(pop).getByRole("radio", { name: /^Make/ }));
    expect(within(pop).getByRole("radio", { name: /^Make/ })).toHaveAttribute("aria-checked", "true");

    // Another tab generated a Make flow; the list refetched.
    view.rerender(dialog(support(true, true), [makeFlow]));
    expect(within(pop).getByRole("radio", { name: /^Make/ })).toHaveAttribute("data-state", "already_generated");
    expect(within(pop).getByRole("radio", { name: /^n8n/ })).toHaveAttribute("data-state", "available");
    expect(within(pop).getByRole("radio", { name: /^n8n/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByTestId("platform-none-selectable")).not.toBeInTheDocument();
    expect(within(pop).getByRole("button", { name: "Generate flow" })).toBeDisabled();

    // n8n can still be chosen.
    fireEvent.click(within(pop).getByRole("radio", { name: /^n8n/ }));
    expect(within(pop).getByRole("button", { name: /n8n/ })).toBeEnabled();
  });

  it("shows the line once no platform can be chosen", () => {
    render(dialog(support(false, true), [makeFlow]));
    expect(screen.getByTestId("platform-none-selectable")).toBeInTheDocument();
  });
});
