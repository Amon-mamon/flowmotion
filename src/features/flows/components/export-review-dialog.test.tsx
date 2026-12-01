import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ExportReviewDialog } from "@/features/flows/components/export-review-dialog";
import { minimalFlow, readyExplanation, readyFlow } from "@/features/flows/fixtures";
import type { FlowDetail } from "@/features/flows/schemas";
import { mockFetch, renderWithQuery } from "@/features/test-utils/render";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const exportUrl = (flow: FlowDetail) => `/api/flows/${flow.id}/export`;

function open(flow: FlowDetail = readyFlow) {
  renderWithQuery(<ExportReviewDialog open onOpenChange={vi.fn()} flow={flow} />);
  return within(screen.getByRole("dialog", { name: "Review before export" }));
}

describe("ExportReviewDialog (design.md Phase 3c, D-76)", () => {
  it("shows the trigger, the numbered steps, the effects, and the fill-in list", () => {
    const dialog = open();
    expect(
      dialog.getByText("Check what this flow does and what you need to set up before you import it into n8n."),
    ).toBeInTheDocument();
    expect(dialog.getByText("Starts when")).toBeInTheDocument();
    expect(dialog.getByText(readyExplanation.trigger.text)).toBeInTheDocument();
    expect(dialog.getByText("Steps")).toBeInTheDocument();
    const steps = dialog.getAllByRole("listitem").map((item) => item.textContent ?? "");
    expect(steps[0]).toContain("1. Is paid order");
    expect(steps[1]).toContain("2. Notify team");

    expect(dialog.getByText("What it does outside n8n")).toBeInTheDocument();
    expect(dialog.getByText("Sends messages to")).toBeInTheDocument();
    expect(dialog.getByText("the team Slack channel")).toBeInTheDocument();
    expect(dialog.getByText("Writes data to")).toBeInTheDocument();
    expect(dialog.getByText("the order_events table")).toBeInTheDocument();
    expect(dialog.getByText("Calls")).toBeInTheDocument();
    expect(dialog.getByText("your API")).toBeInTheDocument();

    expect(dialog.getByText("Fill in after import")).toBeInTheDocument();
    expect(dialog.getByText("Postgres")).toBeInTheDocument();
    expect(dialog.getByText("Connect your Postgres account in n8n on: Log order.")).toBeInTheDocument();
    expect(dialog.getByText("YOUR_SLACK_CHANNEL")).toHaveClass("font-mono");
    expect(dialog.getByText("The channel to post to. Used by Notify team.")).toBeInTheDocument();

    expect(dialog.getByText("Import into n8n 1.74 not yet verified")).toBeInTheDocument();
    expect(
      dialog.getByText("In n8n, choose Import from File and select this file. Flow Motion does not run flows for you."),
    ).toBeInTheDocument();
  });

  it("keeps Download disabled until the checkbox is ticked", () => {
    const dialog = open();
    const download = dialog.getByRole("button", { name: "Download n8n JSON" });
    expect(download).toBeDisabled();
    fireEvent.click(
      dialog.getByRole("checkbox", {
        name: "I understand what this flow does and what I need to set up in n8n.",
      }),
    );
    expect(download).toBeEnabled();
  });

  it("resets the checkbox each time the dialog opens", async () => {
    function Harness() {
      const [isOpen, setIsOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setIsOpen(true)}>
            open review
          </button>
          <ExportReviewDialog open={isOpen} onOpenChange={setIsOpen} flow={readyFlow} />
        </>
      );
    }
    renderWithQuery(<Harness />);

    fireEvent.click(screen.getByRole("button", { name: "open review" }));
    let dialog = within(await screen.findByRole("dialog", { name: "Review before export" }));
    fireEvent.click(dialog.getByRole("checkbox"));
    expect(dialog.getByRole("checkbox")).toBeChecked();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "open review" }));
    dialog = within(await screen.findByRole("dialog", { name: "Review before export" }));
    expect(dialog.getByRole("checkbox")).not.toBeChecked();
    expect(dialog.getByRole("button", { name: "Download n8n JSON" })).toBeDisabled();
  });

  it("shows the single no-effects sentence when all three lists are empty", () => {
    const dialog = open(minimalFlow);
    expect(
      dialog.getByText("This flow does not send messages, write data, or call other services."),
    ).toBeInTheDocument();
    expect(dialog.getByText("This flow has no steps after the trigger.")).toBeInTheDocument();
    expect(dialog.getByText("Nothing to fill in.")).toBeInTheDocument();
    expect(dialog.queryByText("Sends messages to")).not.toBeInTheDocument();
  });

  it("shows only the notice, the checkbox, and the footer when the explanation is null", () => {
    const dialog = open({ ...readyFlow, explanation: null });
    expect(dialog.getByText("Import into n8n 1.74 not yet verified")).toBeInTheDocument();
    expect(dialog.getByRole("checkbox")).not.toBeChecked();
    expect(dialog.getByRole("button", { name: "Download n8n JSON" })).toBeDisabled();
    expect(dialog.queryByText("Starts when")).not.toBeInTheDocument();
    expect(dialog.queryByText("Steps")).not.toBeInTheDocument();
    expect(dialog.queryByText("What it does outside n8n")).not.toBeInTheDocument();
    expect(dialog.queryByText("Fill in after import")).not.toBeInTheDocument();
  });

  it("hides the notice when the import is verified", () => {
    const dialog = open({ ...readyFlow, importVerified: true });
    expect(dialog.queryByText(/not yet verified/)).not.toBeInTheDocument();
  });

  it("shows EXPORT_NOT_VALID inline from the export route", async () => {
    mockFetch([
      {
        match: (url) => url === exportUrl(readyFlow),
        respond: () => ({
          status: 409,
          body: { ok: false, error: { code: "EXPORT_NOT_VALID", message: "server text" } },
        }),
      },
    ]);
    const dialog = open();
    fireEvent.click(dialog.getByRole("checkbox"));
    fireEvent.click(dialog.getByRole("button", { name: "Download n8n JSON" }));
    const alert = await dialog.findByText(
      "This flow cannot be exported. Generate it again from the recommendation.",
    );
    expect(alert).toHaveAttribute("data-notice", "review-download-error");
    expect(dialog.queryByText("server text")).not.toBeInTheDocument();
  });

  it("keeps an explanation containing <b>x</b> literal text", () => {
    const dialog = open({
      ...readyFlow,
      explanation: {
        ...readyExplanation,
        summary: "<b>summary</b>",
        trigger: { ...readyExplanation.trigger, text: "<b>trigger</b>" },
      },
    });
    expect(dialog.getByText("<b>trigger</b>")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Review before export" }).querySelector("b")).toBeNull();
  });
});
