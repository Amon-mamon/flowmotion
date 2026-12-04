import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ReplayStepPanel, caseSummaryText, shownNodeKey } from "@/features/flows/components/replay-step-panel";
import { replayIfFlow, replayIfRun, replayStopFlow, replayStopRun } from "@/features/flows/fixtures";
import { initialReplayState, type ReplayState } from "@/features/flows/replay/machine";
import { buildReplayTimeline } from "@/features/flows/replay/timeline";
import type { TestCaseResult } from "@/schemas/test-run";

const evilPreview = { text: '{ "note": "<script>alert(1)</script>" }', truncated: true, itemCount: 2 };

/** Case 1 with an action on Send receipt and HTML-like text in a field value and the previews. */
const actionCase: TestCaseResult = {
  ...replayIfRun.cases[0]!,
  trigger: { text: '{ "order_id": "<b>1042</b>" }', truncated: false, itemCount: 1 },
  steps: replayIfRun.cases[0]!.steps.map((step) =>
    step.nodeKey === "send_receipt"
      ? {
          ...step,
          input: evilPreview,
          output: null,
          action: {
            kind: "send" as const,
            text: "Would send an email to YOUR_TEAM_EMAIL",
            fields: [{ name: "Subject", value: "<script>alert(2)</script>" }],
            count: 1,
          },
        }
      : step,
  ),
};

const timeline = buildReplayTimeline(replayIfFlow, actionCase);
const done = initialReplayState(timeline, { autoplay: false, reducedMotion: false });
const at = (beat: number, phase: ReplayState["phase"], extra: Partial<ReplayState> = {}): ReplayState => ({
  ...done,
  beat,
  phase,
  playing: phase !== "done",
  ...extra,
});

function renderPanel(state: ReplayState, options: { reducedMotion?: boolean; testCase?: TestCaseResult } = {}) {
  const onSelectStep = vi.fn();
  const testCase = options.testCase ?? actionCase;
  render(
    <ReplayStepPanel
      flow={replayIfFlow}
      testCase={testCase}
      timeline={options.testCase === undefined ? timeline : buildReplayTimeline(replayIfFlow, testCase)}
      state={state}
      reducedMotion={options.reducedMotion ?? false}
      onSelectStep={onSelectStep}
    />,
  );
  return { panel: within(screen.getByRole("complementary", { name: "Step details" })), onSelectStep };
}

describe("ReplayStepPanel (design.md Test replay, side panel)", () => {
  it("shownNodeKey: the selection, else the current step, nothing when finished", () => {
    expect(shownNodeKey(timeline, done)).toBeNull();
    expect(shownNodeKey(timeline, at(1, "running"))).toBe("is_paid");
    expect(shownNodeKey(timeline, { ...done, selectedKey: "log_unpaid" })).toBe("log_unpaid");
  });

  it("a running step: Step k of n, label, short type, then Running this step…", () => {
    const { panel } = renderPanel(at(2, "running"));
    expect(panel.getByText("Step 3 of 3")).toBeInTheDocument();
    expect(panel.getByRole("heading", { level: 4, name: "Send receipt" })).toBeInTheDocument();
    expect(panel.getByText("emailSend")).toBeInTheDocument();
    expect(panel.getByText("Running this step…")).toBeInTheDocument();
    expect(panel.queryByText("Would send an email to YOUR_TEAM_EMAIL")).not.toBeInTheDocument();
  });

  it("a settled step shows the status, items, the action box, and data in → out as plain text", () => {
    const { panel } = renderPanel(at(2, "settled"));
    expect(panel.getByText("Ran")).toBeInTheDocument();
    expect(panel.getByText("Items: 1 in, 1 out")).toBeInTheDocument();
    expect(panel.getByText("Would send an email to YOUR_TEAM_EMAIL")).toBeInTheDocument();
    expect(panel.getByText("Subject")).toBeInTheDocument();
    expect(panel.getByText("<script>alert(2)</script>")).toBeInTheDocument();
    expect(panel.getByText("Nothing was sent.")).toBeInTheDocument();
    expect(panel.getByText("Data in (2 items)")).toBeInTheDocument();
    const dataIn = panel.getByLabelText("Data in preview");
    expect(dataIn.tagName).toBe("PRE");
    expect(dataIn).toHaveAttribute("tabindex", "0");
    expect(dataIn).toHaveClass("max-h-40");
    expect(dataIn.textContent).toBe('{ "note": "<script>alert(1)</script>" }');
    expect(panel.getByText("Preview cut to 1,000 characters.")).toBeInTheDocument();
    expect(panel.getByText("Data out (1 item)")).toBeInTheDocument();
    expect(panel.getByText("Preview not kept for this step.")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });

  it("the trigger shows Sample input then Data out", () => {
    const first = renderPanel(at(0, "settled"));
    expect(first.panel.getByText("Sample input")).toBeInTheDocument();
    expect(first.panel.getByLabelText("Sample input preview").textContent).toBe('{ "order_id": "<b>1042</b>" }');
    expect(first.panel.queryByText(/^Data in/)).not.toBeInTheDocument();
    expect(first.panel.getByText("Data out (1 item)")).toBeInTheDocument();
    expect(document.querySelector("b")).toBeNull();
  });

  it("a branching step shows Took: <labels>", () => {
    const { panel } = renderPanel(at(1, "travel"));
    expect(panel.getByText("Took: true")).toBeInTheDocument();
  });

  it("a selected not-reached node: label and type, no Step line, the not-reached sentence", () => {
    const { panel } = renderPanel({ ...done, selectedKey: "reply_unpaid" });
    expect(panel.getByRole("heading", { level: 4, name: "Reply unpaid" })).toBeInTheDocument();
    expect(panel.getByText("respondToWebhook")).toBeInTheDocument();
    expect(panel.getByText("This step was not reached in this test case.")).toBeInTheDocument();
    expect(panel.queryByText(/^Step \d of/)).not.toBeInTheDocument();
  });

  it("finished: the end summary and the hint", () => {
    const { panel } = renderPanel(done);
    expect(panel.getByRole("heading", { level: 4, name: "Replay finished" })).toBeInTheDocument();
    expect(panel.getByText("All 3 steps that ran passed. 2 steps were not reached.")).toBeInTheDocument();
    expect(panel.getByText("Select any step on the canvas to see its data.")).toBeInTheDocument();
  });

  it("caseSummaryText covers a stopped case", () => {
    const stopCase = replayStopRun.cases[0]!;
    expect(caseSummaryText(stopCase, buildReplayTimeline(replayStopFlow, stopCase))).toBe(
      "All 3 steps that ran passed. The flow stopped on purpose at Reject order. 1 step was not reached.",
    );
  });

  it("R4b-4: the end summary counts only canvas steps, like the progress", () => {
    const base = replayIfRun.cases[0]!;
    const lastPosition = Math.max(...base.steps.map((step) => step.position));
    const offCanvas: TestCaseResult = {
      ...base,
      steps: [
        ...base.steps,
        { ...base.steps[0]!, nodeKey: "not_on_canvas", label: "Ghost step", position: lastPosition + 1 },
        {
          ...base.steps[0]!,
          nodeKey: "also_not_on_canvas",
          label: "Ghost 2",
          status: "not_reached",
          position: lastPosition + 2,
        },
      ],
    };
    const offTimeline = buildReplayTimeline(replayIfFlow, offCanvas);
    expect(caseSummaryText(offCanvas, offTimeline)).toBe(caseSummaryText(base, buildReplayTimeline(replayIfFlow, base)));
    const ran = [...offTimeline.stepOf.values()].filter((step) => step.status !== "not_reached").length;
    expect(ran).toBe(offTimeline.beats.length);
    expect(caseSummaryText(offCanvas, offTimeline)).toContain(`${offTimeline.beats.length} steps that ran`);
    // The reduced-motion step list shows the same canvas steps.
    const { panel } = renderPanel({ ...done, reducedMotion: true }, { reducedMotion: true, testCase: offCanvas });
    expect(panel.queryByText(/Ghost/)).toBeNull();
    expect(panel.getByText(`All ${offTimeline.beats.length} steps that ran passed. 2 steps were not reached.`)).toBeInTheDocument();
  });

  it("a failed step lists its problems", () => {
    const failing: TestCaseResult = {
      ...actionCase,
      passed: false,
      steps: actionCase.steps.map((step) =>
        step.nodeKey === "is_paid"
          ? {
              ...step,
              status: "failed" as const,
              problems: [{ rule: "S1" as const, severity: "error" as const, text: "<i>missing</i> field" }],
            }
          : step,
      ),
    };
    const { panel } = renderPanel({ ...done, selectedKey: "is_paid" }, { testCase: failing });
    expect(panel.getByText("Problem")).toBeInTheDocument();
    expect(panel.getByText("<i>missing</i> field").closest("[data-severity]")).toHaveAttribute("data-severity", "error");
    expect(document.querySelector("i")).toBeNull();
  });

  it("reduced motion: a Steps list with every step, the active row marked, rows select", () => {
    const { panel, onSelectStep } = renderPanel(at(1, "settled", { playing: false }), { reducedMotion: true });
    expect(panel.getByRole("heading", { level: 4, name: "Steps" })).toBeInTheDocument();
    const rows = panel.getAllByRole("button");
    expect(rows.map((row) => row.textContent)).toEqual([
      "1. Order webhookRan",
      "2. Is paid orderRan",
      "3. Send receiptRan",
      "4. Reply unpaidNot reached",
      "5. Log unpaidNot reached",
    ]);
    expect(rows[1]).toHaveAttribute("aria-current", "true");
    expect(rows[0]).not.toHaveAttribute("aria-current");
    expect(rows[3]).toHaveClass("text-muted-foreground");
    fireEvent.click(rows[4]!);
    expect(onSelectStep).toHaveBeenCalledWith("log_unpaid");
  });

  it("no Steps list without reduced motion", () => {
    const { panel } = renderPanel(done);
    expect(panel.queryByRole("heading", { level: 4, name: "Steps" })).not.toBeInTheDocument();
  });
});
