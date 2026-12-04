import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ExportReviewDialog } from "@/features/flows/components/export-review-dialog";
import { FlowTabProvider, SetupTabProvider } from "@/features/flows/components/flow-tabs";
import {
  bugSummary,
  guideFlow,
  internalSummary,
  limitSummary,
  makeFlow,
  partialSummary,
  simulatedSummary,
  minimalExplanation,
  minimalFlow,
  readyExplanation,
  readyFlow,
  webhookFlow,
} from "@/features/flows/fixtures";
import type { FlowDetail } from "@/features/flows/schemas";
import { mockFetch, renderWithQuery } from "@/features/test-utils/render";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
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

  it("shows the single no-effects sentence when all five lists are empty and the trigger is not public", () => {
    const dialog = open(minimalFlow);
    expect(
      dialog.getByText(
        "This flow does not read or write data, send messages, call other services, or answer a webhook caller.",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByText("This flow has no steps after the trigger.")).toBeInTheDocument();
    expect(dialog.getByText("Nothing to fill in.")).toBeInTheDocument();
    expect(dialog.queryByText("Sends messages to")).not.toBeInTheDocument();
    expect(dialog.queryByText("Reads data from")).not.toBeInTheDocument();
    expect(dialog.queryByText("Answers the webhook caller with")).not.toBeInTheDocument();
    expect(dialog.queryByText("Anyone who has this flow's webhook URL can start it.")).not.toBeInTheDocument();
  });

  it("shows the public webhook notice, reads data, and the webhook caller answer (S3c-1)", () => {
    const dialog = open(webhookFlow);
    expect(dialog.getByText("Anyone who has this flow's webhook URL can start it.")).toBeInTheDocument();
    expect(
      dialog.getByText(
        "Before you activate the workflow, turn on authentication in the Webhook node in n8n, unless the flow is meant to be public.",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByText("Reads data from")).toBeInTheDocument();
    expect(dialog.getByText("Postgres table orders")).toBeInTheDocument();
    expect(dialog.getByText("Answers the webhook caller with")).toBeInTheDocument();
    expect(dialog.getByText("Status 200 with the fields ok")).toBeInTheDocument();
    expect(dialog.queryByText("Sends messages to")).not.toBeInTheDocument();
    expect(dialog.queryByText(/does not read or write data/)).not.toBeInTheDocument();
  });

  it("shows only the notice when the lists are empty but the trigger is public", () => {
    const dialog = open({
      ...minimalFlow,
      explanation: { ...minimalExplanation, effects: { ...minimalExplanation.effects, publicTrigger: true } },
    });
    expect(dialog.getByText("Anyone who has this flow's webhook URL can start it.")).toBeInTheDocument();
    expect(dialog.queryByText(/does not read or write data/)).not.toBeInTheDocument();
    expect(dialog.queryByText("Sends messages to")).not.toBeInTheDocument();
  });

  it("renders a 900-character step text in full (S3c-6)", () => {
    const text = "Reads the full order and checks every field. ".repeat(20).trimEnd().padEnd(900, "x");
    expect(text).toHaveLength(900);
    const dialog = open({
      ...readyFlow,
      explanation: {
        ...readyExplanation,
        steps: readyExplanation.steps.map((step) =>
          step.nodeKey === "fetch_order" ? { ...step, text } : step,
        ),
      },
    });
    expect(dialog.getByText(text)).toBeInTheDocument();
    expect(dialog.getByText(text).textContent).toBe(text);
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

  it("shows the compact setup guide in place of Fill in after import (Phase 3d)", () => {
    const dialog = open(guideFlow);
    expect(dialog.getByText("Setup guide")).toBeInTheDocument();
    expect(dialog.queryByText("Fill in after import")).not.toBeInTheDocument();
    expect(dialog.getByText("Needs setup")).toBeInTheDocument();
    expect(dialog.getByText("New service: Slack · Extra steps: Google")).toBeInTheDocument();
    expect(dialog.getByText("0 of 22 steps done")).toBeInTheDocument();
    expect(dialog.getByRole("progressbar", { name: "Setup progress" })).toHaveAttribute(
      "aria-valuenow",
      "0",
    );

    // Every section starts collapsed; no intro, evidence, or links in compact mode.
    for (const button of dialog.getAllByRole("button", { name: "Show steps" })) {
      expect(button).toHaveAttribute("aria-expanded", "false");
    }
    expect(dialog.getByText("Connect Email (SMTP)")).toBeInTheDocument();
    expect(dialog.getByText("Already in your app")).toBeInTheDocument();
    expect(dialog.queryByText("resend")).not.toBeInTheDocument();
    expect(dialog.queryByText("Found in your code:")).not.toBeInTheDocument();
    expect(dialog.queryByText("Official guides")).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Open the full setup guide" })).toBeInTheDocument();

    // The Phase 3c checkbox still alone unlocks the download.
    const download = dialog.getByRole("button", { name: "Download n8n JSON" });
    expect(download).toBeDisabled();
  });

  it("ticking a step in the compact guide never enables Download", () => {
    const dialog = open(guideFlow);
    const smtp = dialog.getByRole("heading", { level: 4, name: "Connect Email (SMTP)" }).closest("li");
    expect(smtp).not.toBeNull();
    fireEvent.click(within(smtp as HTMLElement).getByText("Show steps"));
    fireEvent.click(
      within(smtp as HTMLElement).getByRole("checkbox", { name: /In Resend, open API Keys/ }),
    );
    expect(dialog.getByText("1 of 22 steps done")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Download n8n JSON" })).toBeDisabled();
    expect(
      window.localStorage.getItem(`fm:setup-guide:${guideFlow.id}:v1`),
    ).toBe(JSON.stringify(["credential:smtp:1"]));
  });

  it("Open the full setup guide closes and selects the tab through the provider", () => {
    const onOpen = vi.fn();
    renderWithQuery(
      <SetupTabProvider onOpenSetup={onOpen}>
        <ExportReviewDialog open onOpenChange={vi.fn()} flow={guideFlow} />
      </SetupTabProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open the full setup guide" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("keeps Fill in after import when setupGuide is null", () => {
    const dialog = open({ ...guideFlow, setupGuide: null });
    expect(dialog.getByText("Fill in after import")).toBeInTheDocument();
    expect(dialog.queryByText("Setup guide")).not.toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "Open the full setup guide" })).not.toBeInTheDocument();
  });
});

describe("ExportReviewDialog: Test result (design.md Phase 4, OC-20)", () => {
  const shortLabel = "I understand what this flow does and what I need to set up in n8n.";
  const longLabel =
    "I understand what this flow does, what I need to set up in n8n, and that its last test found problems.";
  const section = (dialog: ReturnType<typeof open>) =>
    within(dialog.getByText("Test result").closest("section") as HTMLElement);

  it("sits right after What it does outside n8n", () => {
    const dialog = open();
    const headings = dialog.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(headings.indexOf("Test result")).toBe(headings.indexOf("What it does outside n8n") + 1);
  });

  it("with no run shows the not-tested line, the link, and the short checkbox label", () => {
    const dialog = open({ ...readyFlow, latestTestRun: null });
    const result = section(dialog);
    expect(result.getByText("This flow has not been tested on mock data yet.")).toBeInTheDocument();
    expect(result.getByRole("button", { name: "Open the Test tab" })).toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: shortLabel })).toBeInTheDocument();
  });

  it("a simulated run shows the badge and the required sentence, with no link", () => {
    const dialog = open({ ...readyFlow, latestTestRun: simulatedSummary });
    const result = section(dialog);
    expect(result.getByText("Simulated")).toBeInTheDocument();
    expect(
      result.getByText(
        "Every step passed with sample data in Flow Motion. Last step: add your credentials in n8n and run it once to go live.",
      ),
    ).toBeInTheDocument();
    expect(result.queryByRole("button", { name: "Open the Test tab" })).not.toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: shortLabel })).toBeInTheDocument();
  });

  it("a passing Valid run shows the branch count and the link", () => {
    const dialog = open({ ...readyFlow, latestTestRun: partialSummary });
    const result = section(dialog);
    expect(result.getByText("All test cases passed. 1 of 2 branches were tested.")).toBeInTheDocument();
    expect(result.queryByText("Simulated")).not.toBeInTheDocument();
    expect(result.getByRole("button", { name: "Open the Test tab" })).toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: shortLabel })).toBeInTheDocument();
  });

  it("a failing run shows the warning, the long label, and Download still works", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ name: "x", nodes: [] }), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": 'attachment; filename="flow.n8n.json"',
          },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:flow"), revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const dialog = open({ ...readyFlow, latestTestRun: bugSummary });
    const result = section(dialog);
    const notice = result.getByRole("note");
    expect(notice).toHaveAttribute("data-notice", "review-test-problems");
    expect(notice).toHaveTextContent(
      `The last test on mock data found problems in ${bugSummary.failedCaseCount} of ${bugSummary.caseCount} test cases. The flow may not work as expected in n8n.`,
    );
    expect(notice).not.toHaveClass("text-primary");
    expect(result.getByRole("button", { name: "Open the Test tab" })).toBeInTheDocument();
    expect(dialog.queryByRole("checkbox", { name: shortLabel })).not.toBeInTheDocument();

    const download = dialog.getByRole("button", { name: "Download n8n JSON" });
    expect(download).toBeDisabled();
    fireEvent.click(dialog.getByRole("checkbox", { name: longLabel }));
    expect(download).toBeEnabled();
    fireEvent.click(download);
    expect(await dialog.findByText("Downloaded. You can close this window.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([limitSummary, internalSummary])("a run that could not finish shows its notice and the long label", (run) => {
    const dialog = open({ ...readyFlow, latestTestRun: run });
    const result = section(dialog);
    expect(
      result.getByText("The last test on mock data could not finish. The flow may not work as expected in n8n."),
    ).toBeInTheDocument();
    expect(result.getByRole("button", { name: "Open the Test tab" })).toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: longLabel })).toBeInTheDocument();
  });

  it("Open the Test tab closes the dialog and selects the tab through the provider", () => {
    const onSelectTab = vi.fn();
    const onOpenChange = vi.fn();
    renderWithQuery(
      <FlowTabProvider onSelectTab={onSelectTab}>
        <ExportReviewDialog open onOpenChange={onOpenChange} flow={{ ...readyFlow, latestTestRun: bugSummary }} />
      </FlowTabProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open the Test tab" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSelectTab).toHaveBeenCalledWith("test");
  });

  it("shows no Test result section when explanation is null", () => {
    const dialog = open({ ...readyFlow, explanation: null, latestTestRun: bugSummary });
    expect(dialog.queryByText("Test result")).not.toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: longLabel })).toBeInTheDocument();
  });
});

describe("ExportReviewDialog: platform copy (Phase 5a, OC-27)", () => {
  it("n8n: the download button and import helper read from PLATFORM_COPY (today's exact strings)", () => {
    const dialog = open(readyFlow);
    expect(dialog.getByRole("button", { name: "Download n8n JSON" })).toBeInTheDocument();
    expect(
      dialog.getByText("In n8n, choose Import from File and select this file. Flow Motion does not run flows for you."),
    ).toBeInTheDocument();
  });

  it("a platform that is not live has no download button and the coming-soon line", () => {
    const dialog = open(makeFlow);
    expect(dialog.queryByRole("button", { name: /Download/ })).not.toBeInTheDocument();
    expect(dialog.getByText("Export for Make is coming soon.")).toBeInTheDocument();
  });
});
