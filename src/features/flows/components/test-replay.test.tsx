import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestReplay, defaultCaseId } from "@/features/flows/components/test-replay";
import { replayIfFlow, replayIfRun, replayStopFlow, replayStopRun } from "@/features/flows/fixtures";
import type { TestRun } from "@/schemas/test-run";

/*
 * replayIfRun case 1 ("Is paid order: true"): Order webhook → Is paid order →
 * Send receipt run; Reply unpaid and Log unpaid are not reached. 3 beats:
 * 600 + 400 + 500 (edge), 600 + 400 + 500 (edge), 600 + 400 (last) = 4,000 ms at 1x.
 */
const FULL_1X = 4000;

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduce : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

/**
 * Advances the fake clock 1 ms per `act`, so each timer the replay sets after a
 * state change is scheduled at the right moment (effects flush per act).
 */
const advance = (ms: number) => {
  for (let i = 0; i < ms; i += 1) {
    act(() => {
      vi.advanceTimersByTime(1);
    });
  }
};

/**
 * React Flow calls `onInit` from its own 1 ms `setTimeout` on mount (never
 * cleared); let it run before counting the replay's timers.
 */
const flushCanvasInit = () => advance(1);

const progress = () => screen.getByTestId("replay-progress").textContent;
const live = () => screen.getByTestId("replay-live").textContent;
const panel = () => within(screen.getByRole("complementary", { name: "Step details" }));
const runState = (key: string) => document.querySelector(`[data-node-key="${key}"]`)?.getAttribute("data-run-state");
const toolbar = () => within(screen.getByRole("toolbar", { name: "Replay controls" }));

/** case 2 fails at Reply unpaid: it becomes the default case. */
const failingSecond: TestRun = {
  ...replayIfRun,
  passed: false,
  failedCaseCount: 1,
  cases: [
    replayIfRun.cases[0]!,
    {
      ...replayIfRun.cases[1]!,
      passed: false,
      steps: replayIfRun.cases[1]!.steps.map((step) =>
        step.nodeKey === "reply_unpaid"
          ? {
              ...step,
              status: "failed" as const,
              problems: [{ rule: "S1" as const, severity: "error" as const, text: "Reply unpaid reads a missing field." }],
            }
          : step,
      ),
    },
  ],
};

beforeEach(() => {
  vi.useFakeTimers();
  stubReducedMotion(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("TestReplay (design.md Test replay, R6)", () => {
  it("default case: the first failed case, else the first", () => {
    expect(defaultCaseId(replayIfRun)).toBe("case-1");
    expect(defaultCaseId(failingSecond)).toBe("case-2");
    expect(defaultCaseId({ cases: [] })).toBeNull();
  });

  it("renders the heading and the honest copy", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} />);
    expect(screen.getByRole("heading", { level: 3, name: "Replay of the test run" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "This replays the stored test step by step on the canvas. Each step appears once, in canvas order, with the data it got and what it would do. Nothing is sent, written, or called.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Animation is off/)).not.toBeInTheDocument();
  });

  it("on load shows the default case's final state, paused, with Play and Replay", () => {
    render(<TestReplay flow={replayIfFlow} run={failingSecond} />);
    expect(progress()).toBe("Finished");
    expect(toolbar().getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(toolbar().getByRole("button", { name: "Replay" })).toBeInTheDocument();
    expect(toolbar().getByRole("button", { name: "Next step" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Test case" })).toHaveValue("case-2");
    expect(runState("reply_unpaid")).toBe("failed");
    expect(runState("send_receipt")).toBe("faded");
    expect(panel().getByRole("heading", { level: 4, name: "Replay finished" })).toBeInTheDocument();
    expect(panel().getByText("1 of 4 steps found a problem. 1 step was not reached.")).toBeInTheDocument();
    expect(panel().getByText("Select any step on the canvas to see its data.")).toBeInTheDocument();
    // Nothing is announced on load and no timer runs.
    expect(live()).toBe("");
    flushCanvasInit();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("R4b-2: Pause in travel pauses the pulse dot; Play restarts it with the timer", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    advance(600 + 400 + 100);
    const moving = document.querySelector("[data-replay-dot]") as SVGElement | null;
    expect(moving).not.toBeNull();
    expect(moving!.style.animationPlayState).toBe("running");

    fireEvent.click(toolbar().getByRole("button", { name: "Pause" }));
    const paused = document.querySelector("[data-replay-dot]") as SVGElement | null;
    expect(paused).toHaveAttribute("data-paused", "true");
    expect(paused!.style.animationPlayState).toBe("paused");

    fireEvent.click(toolbar().getByRole("button", { name: "Play" }));
    const restarted = document.querySelector("[data-replay-dot]") as SVGElement | null;
    expect(restarted).not.toBeNull();
    expect(restarted).not.toBe(paused);
    expect(restarted!.style.animationPlayState).toBe("running");
  });

  it("R4b-2: a hidden tab pauses the pulse dot", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    advance(600 + 400 + 100);
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(document.querySelector("[data-replay-dot]")).toHaveAttribute("data-paused", "true");
    visibility.mockRestore();
  });

  it("autoplay goes Step 1 of 3 … Finished in exactly the summed durations, announcing each settled step", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    expect(progress()).toBe("Step 1 of 3");
    expect(runState("order_webhook")).toBe("running");
    expect(runState("is_paid")).toBe("waiting");
    expect(panel().getByText("Running this step…")).toBeInTheDocument();
    expect(panel().getByText("Step 1 of 3")).toBeInTheDocument();
    expect(live()).toBe("");
    expect(toolbar().getByRole("button", { name: "Pause" })).toBeInTheDocument();

    advance(600);
    expect(runState("order_webhook")).toBe("passed");
    expect(live()).toBe("Step 1 of 3, Order webhook: Ran.");
    expect(panel().getByText("Sample input")).toBeInTheDocument();

    advance(400 + 500);
    expect(progress()).toBe("Step 2 of 3");
    expect(runState("is_paid")).toBe("running");
    expect(live()).toBe("");

    advance(600);
    expect(live()).toBe("Step 2 of 3, Is paid order: Ran.");
    // The untaken branch fades as soon as the if's result shows.
    expect(runState("reply_unpaid")).toBe("faded");
    expect(runState("log_unpaid")).toBe("faded");

    advance(400 + 500 + 600);
    expect(progress()).toBe("Step 3 of 3");
    expect(live()).toBe("Step 3 of 3, Send receipt: Ran.");
    advance(399);
    expect(progress()).toBe("Step 3 of 3");
    advance(1);
    expect(progress()).toBe("Finished");
    expect(live()).toBe("Replay finished. All 3 steps that ran passed. 2 steps were not reached.");
    expect(panel().getByRole("heading", { level: 4, name: "Replay finished" })).toBeInTheDocument();
    expect(toolbar().getByRole("button", { name: "Play" })).toBeInTheDocument();
    // Finished stays finished (the canvas may still be easing its last centring).
    advance(1000);
    expect(progress()).toBe("Finished");
  });

  it("2x halves every phase", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    fireEvent.click(toolbar().getByRole("button", { name: "2x" }));
    expect(toolbar().getByRole("button", { name: "2x" })).toHaveAttribute("aria-pressed", "true");
    expect(toolbar().getByRole("button", { name: "1x" })).toHaveAttribute("aria-pressed", "false");
    advance(FULL_1X / 2 - 1);
    expect(progress()).toBe("Step 3 of 3");
    advance(1);
    expect(progress()).toBe("Finished");
  });

  it("Pause stops the timer, Play resumes", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    fireEvent.click(toolbar().getByRole("button", { name: "Pause" }));
    flushCanvasInit();
    expect(vi.getTimerCount()).toBe(0);
    advance(FULL_1X);
    expect(progress()).toBe("Step 1 of 3");
    fireEvent.click(toolbar().getByRole("button", { name: "Play" }));
    advance(FULL_1X);
    expect(progress()).toBe("Finished");
  });

  it("Next step pauses and moves one step; Replay restarts from step 1 and plays", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    fireEvent.click(toolbar().getByRole("button", { name: "Next step" }));
    expect(progress()).toBe("Step 1 of 3");
    expect(runState("order_webhook")).toBe("passed");
    expect(toolbar().getByRole("button", { name: "Play" })).toBeInTheDocument();
    fireEvent.click(toolbar().getByRole("button", { name: "Next step" }));
    expect(progress()).toBe("Step 2 of 3");
    fireEvent.click(toolbar().getByRole("button", { name: "Next step" }));
    fireEvent.click(toolbar().getByRole("button", { name: "Next step" }));
    expect(progress()).toBe("Finished");
    expect(toolbar().getByRole("button", { name: "Next step" })).toBeDisabled();

    fireEvent.click(toolbar().getByRole("button", { name: "Replay" }));
    expect(progress()).toBe("Step 1 of 3");
    expect(runState("order_webhook")).toBe("running");
    expect(runState("send_receipt")).toBe("waiting");
    expect(toolbar().getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("Play from the final state restarts at step 1", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} />);
    fireEvent.click(toolbar().getByRole("button", { name: "Play" }));
    expect(progress()).toBe("Step 1 of 3");
    advance(FULL_1X);
    expect(progress()).toBe("Finished");
  });

  it("the case picker lists every case and shows the chosen case's final state, paused", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    const select = screen.getByRole("combobox", { name: "Test case" });
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Is paid order: true · Passed",
      "Is paid order: false · Passed",
    ]);
    fireEvent.change(select, { target: { value: "case-2" } });
    expect(progress()).toBe("Finished");
    expect(toolbar().getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(runState("send_receipt")).toBe("faded");
    expect(runState("log_unpaid")).toBe("passed");
    expect(panel().getByText("All 4 steps that ran passed. 1 step was not reached.")).toBeInTheDocument();
    flushCanvasInit();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("no case picker with a single case", () => {
    render(<TestReplay flow={replayStopFlow} run={replayStopRun} />);
    expect(screen.queryByRole("combobox", { name: "Test case" })).not.toBeInTheDocument();
    expect(
      panel().getByText(
        "All 3 steps that ran passed. The flow stopped on purpose at Reject order. 1 step was not reached.",
      ),
    ).toBeInTheDocument();
    expect(runState("reject")).toBe("stopped");
  });

  it("pauses when the browser tab is hidden and does not resume", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    flushCanvasInit();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(vi.getTimerCount()).toBe(0);
    visibility.mockReturnValue("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    advance(FULL_1X);
    expect(progress()).toBe("Step 1 of 3");
    expect(toolbar().getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("unmounting (leaving the Test tab) clears every timer", () => {
    const view = render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    flushCanvasInit();
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clicking a node pauses and shows that step's data; a not-reached node says so", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    advance(FULL_1X);
    const sendReceipt = document.querySelector('[data-node-key="send_receipt"] > button') as HTMLElement;
    fireEvent.click(sendReceipt);
    expect(sendReceipt).toHaveAttribute("aria-current", "step");
    expect(panel().getByRole("heading", { level: 4, name: "Send receipt" })).toBeInTheDocument();
    expect(panel().getByText("Step 3 of 3")).toBeInTheDocument();
    expect(panel().getByText("Data in (1 item)")).toBeInTheDocument();
    expect(panel().getByText("Data out (1 item)")).toBeInTheDocument();
    expect(panel().getByRole("generic", { name: "Data in preview" }).textContent).toBe('{ "order_id": 1042 }');

    fireEvent.keyDown(document.querySelector('[data-node-key="reply_unpaid"] > button')!, { key: "Enter" });
    expect(panel().getByRole("heading", { level: 4, name: "Reply unpaid" })).toBeInTheDocument();
    expect(panel().getByText("This step was not reached in this test case.")).toBeInTheDocument();
    expect(panel().queryByText(/^Step \d of/)).not.toBeInTheDocument();
  });

  it("selecting a node while playing pauses the replay", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    fireEvent.click(document.querySelector('[data-node-key="is_paid"] > button')!);
    expect(toolbar().getByRole("button", { name: "Play" })).toBeInTheDocument();
    flushCanvasInit();
    expect(vi.getTimerCount()).toBe(0);
    expect(panel().getByRole("heading", { level: 4, name: "Is paid order" })).toBeInTheDocument();
    expect(panel().getByText("Took: true")).toBeInTheDocument();
  });

  it("case names and labels stay literal text", () => {
    const evil: TestRun = {
      ...replayIfRun,
      cases: [{ ...replayIfRun.cases[0]!, name: "<script>alert(1)</script>" }, replayIfRun.cases[1]!],
    };
    render(<TestReplay flow={replayIfFlow} run={evil} />);
    expect(screen.getByRole("option", { name: "<script>alert(1)</script> · Passed" })).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });
});

describe("TestReplay under reduced motion", () => {
  beforeEach(() => {
    stubReducedMotion(true);
  });

  it("no Play, no speed, no autoplay; the explanation line and the full step list", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} autoplay />);
    expect(
      screen.getByText(
        "Animation is off because your device asks for reduced motion. Press Replay, then Next step, to go through the test one step at a time.",
      ),
    ).toBeInTheDocument();
    expect(toolbar().queryByRole("button", { name: "Play" })).not.toBeInTheDocument();
    expect(toolbar().queryByRole("button", { name: "Pause" })).not.toBeInTheDocument();
    expect(toolbar().queryByRole("group", { name: "Speed" })).not.toBeInTheDocument();
    expect(progress()).toBe("Finished");
    flushCanvasInit();
    expect(vi.getTimerCount()).toBe(0);

    const rows = panel()
      .getAllByRole("button")
      .filter((row) => row.hasAttribute("data-step-row"));
    expect(rows.map((row) => row.textContent)).toEqual([
      "1. Order webhookRan",
      "2. Is paid orderRan",
      "3. Send receiptRan",
      "4. Reply unpaidNot reached",
      "5. Log unpaidNot reached",
    ]);
  });

  it("Replay goes to step 1 settled, Next step moves instantly, never a timer or a pulse", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} />);
    fireEvent.click(toolbar().getByRole("button", { name: "Replay" }));
    expect(progress()).toBe("Step 1 of 3");
    expect(runState("order_webhook")).toBe("passed");
    expect(live()).toBe("Step 1 of 3, Order webhook: Ran.");
    expect(panel().getByRole("button", { name: /^1\. Order webhook/ })).toHaveAttribute("aria-current", "true");
    fireEvent.click(toolbar().getByRole("button", { name: "Next step" }));
    expect(progress()).toBe("Step 2 of 3");
    expect(live()).toBe("Step 2 of 3, Is paid order: Ran.");
    expect(document.querySelector("[data-replay-dot]")).toBeNull();
    flushCanvasInit();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clicking a step row selects that step", () => {
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} />);
    fireEvent.click(panel().getByRole("button", { name: /^3\. Send receipt/ }));
    expect(panel().getByRole("button", { name: /^3\. Send receipt/ })).toHaveAttribute("aria-current", "true");
    expect(panel().getByRole("heading", { level: 4, name: "Send receipt" })).toBeInTheDocument();
  });
});
