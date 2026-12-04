import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TestPanel } from "@/features/flows/components/test-panel";
import { useFlow } from "@/features/flows/queries";
import {
  bugRun,
  internalRun,
  limitRun,
  partialRun,
  readyFlow,
  simulatedRun,
} from "@/features/flows/fixtures";
import { fail, mockFetch, ok, renderWithQuery } from "@/features/test-utils/render";
import type { FlowDetail } from "@/features/flows/schemas";
import type { TestRun } from "@/schemas/test-run";

const flow: FlowDetail = { ...readyFlow, id: "flow-test" };
const testUrl = `/api/flows/${flow.id}/test`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** GET returns `run`; POST returns `postRun` (or the same run). */
function serveTest(run: TestRun | null, postRun: TestRun = run as TestRun) {
  return mockFetch([
    { match: (url) => url === testUrl, respond: () => ok({ testRun: run }) },
    { method: "POST", match: (url) => url === testUrl, respond: () => ok({ testRun: postRun }, 201) },
  ]);
}

function serveTestPostError(code: string, message: string, status: number) {
  return mockFetch([
    { match: (url) => url === testUrl, respond: () => ok({ testRun: null }) },
    { method: "POST", match: (url) => url === testUrl, respond: () => fail(code, message, status) },
  ]);
}

const twoFailed: TestRun = {
  ...bugRun,
  caseCount: 2,
  failedCaseCount: 2,
  problemCount: 2,
  warningCount: 2,
  cases: [...bugRun.cases, { ...bugRun.cases[0]!, id: "case-2" }],
};

const onePassed: TestRun = { ...simulatedRun, caseCount: 1, cases: [simulatedRun.cases[0]!] };

describe("TestPanel (design.md, Phase 4 Test tab)", () => {
  it("shows the summary copy and Not tested yet with no run", async () => {
    serveTest(null);
    renderWithQuery(<TestPanel flow={flow} />);

    expect(screen.getByRole("heading", { level: 2, name: "Test this flow on mock data" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Flow Motion runs every step on sample data it builds from your app's field names. Nothing is sent, written, or called: each step shows what it would do.",
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText("Not tested yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run test" })).toBeInTheDocument();
    expect(screen.queryByText("Test cases")).not.toBeInTheDocument();
    expect(screen.queryByText("Branches")).not.toBeInTheDocument();
  });

  it.each([
    [limitRun, "The test stopped because the flow made too much data in the simulation."],
    [internalRun, "The test could not finish. Try again."],
    [bugRun, "The test case found problems."],
    [twoFailed, "2 of 2 test cases found problems."],
    [onePassed, "The test case passed."],
    [simulatedRun, "All 2 test cases passed."],
  ] as const)("shows the result line for a run", async (run, line) => {
    serveTest(run);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByText(line)).toBeInTheDocument();
  });

  it("shows the coverage line and the Simulated wording only for a simulated run", async () => {
    serveTest(partialRun);
    const first = renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByText("1 of 2 branches tested.")).toBeInTheDocument();
    expect(screen.queryByText(/Simulated with mock data/)).not.toBeInTheDocument();
    first.unmount();

    serveTest(simulatedRun);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByText("2 of 2 branches tested.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Every step passed with sample data in Flow Motion. Last step: add your credentials in n8n and run it once to go live.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Simulated")).toBeInTheDocument();
  });

  it("shows the tested meta line and the automatic-run note for a generated run", async () => {
    serveTest(simulatedRun);
    renderWithQuery(<TestPanel flow={flow} />);
    const meta = await screen.findByTestId("test-meta");
    expect(meta.textContent).toMatch(/^Tested .+ · Run automatically when the flow was generated$/);
  });

  it("shows a plain tested line for a user run", async () => {
    serveTest(partialRun);
    renderWithQuery(<TestPanel flow={flow} />);
    const meta = await screen.findByTestId("test-meta");
    expect(meta.textContent).toMatch(/^Tested /);
    expect(meta.textContent).not.toMatch(/Run automatically/);
  });

  it("lists the credentials and placeholders the test does not check", async () => {
    serveTest(simulatedRun);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByText("Not checked by this test")).toBeInTheDocument();
    expect(
      screen.getByText("Your real credentials and the values you fill in after import:"),
    ).toBeInTheDocument();
    expect(screen.getByText("Email (SMTP)")).toBeInTheDocument();
    expect(screen.getByText("YOUR_TEAM_EMAIL")).toBeInTheDocument();
  });

  it("omits Not checked when the run expects no setup", async () => {
    serveTest(limitRun);
    renderWithQuery(<TestPanel flow={flow} />);
    await screen.findByText("The test stopped because the flow made too much data in the simulation.");
    expect(screen.queryByText("Not checked by this test")).not.toBeInTheDocument();
  });

  it("renders the Branches card with covered and uncovered rows", async () => {
    serveTest(simulatedRun);
    const first = renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByRole("heading", { level: 3, name: "Branches" })).toBeInTheDocument();
    expect(screen.getByText("2 of 2 tested")).toBeInTheDocument();
    expect(screen.getByText("Is paid order → true")).toBeInTheDocument();
    expect(screen.getByText("Tested in Sample run")).toBeInTheDocument();
    first.unmount();

    serveTest(bugRun);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByText("Check reservation → false")).toBeInTheDocument();
    expect(screen.getByText("Not tested")).toBeInTheDocument();
    expect(screen.getByText("No test case reached this branch.")).toBeInTheDocument();
  });

  it("starts a failed case expanded and a passed one collapsed", async () => {
    serveTest(simulatedRun);
    const first = renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByRole("heading", { level: 3, name: "Test cases" })).toBeInTheDocument();
    expect(document.getElementById("test-case-case-1-body")).toHaveAttribute("hidden");
    first.unmount();

    serveTest(bugRun);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByText("Problems found")).toBeInTheDocument();
    expect(document.getElementById("test-case-case-1-body")).not.toHaveAttribute("hidden");
  });

  it("Run test posts once, shows Running…, and renders the returned run", async () => {
    let release: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = mockFetch([
      { match: (url) => url === testUrl, respond: () => ok({ testRun: null }) },
      {
        method: "POST",
        match: (url) => url === testUrl,
        respond: async () => {
          await pending;
          return ok({ testRun: simulatedRun }, 201);
        },
      },
    ]);
    renderWithQuery(<TestPanel flow={flow} />);

    fireEvent.click(await screen.findByRole("button", { name: "Run test" }));
    const busy = await screen.findByRole("button", { name: "Running…" });
    expect(busy).toBeDisabled();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);

    release();
    expect(await screen.findByText("All 2 test cases passed.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run test again" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it.each([
    ["RATE_LIMITED", 429, "server text", "Too many requests, try again in a minute"],
    ["VALIDATION_ERROR", 422, "The flow is not ready.", "The flow is not ready."],
    ["INTERNAL", 500, "server text", "Could not run the test. Try again."],
  ])("%s is shown inline under the button", async (code, status, message, text) => {
    serveTestPostError(code, message, status);
    renderWithQuery(<TestPanel flow={flow} />);
    fireEvent.click(await screen.findByRole("button", { name: "Run test" }));
    const alert = await screen.findByText(text);
    expect(alert).toHaveAttribute("data-notice", "test-run-error");
    if (code !== "VALIDATION_ERROR") {
      expect(screen.queryByText("server text")).not.toBeInTheDocument();
    }
  });

  it("shows the load error and Try again when the GET fails", async () => {
    mockFetch([
      { match: (url) => url === testUrl, respond: () => fail("INTERNAL", "boom", 500) },
    ]);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByText("Could not load the test result.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("server text with HTML characters stays literal", async () => {
    const evil: TestRun = {
      ...simulatedRun,
      cases: [
        {
          ...simulatedRun.cases[0]!,
          name: "<script>alert(1)</script>",
          steps: simulatedRun.cases[0]!.steps.map((step) =>
            step.action !== null
              ? { ...step, action: { ...step.action, text: "<b>sent</b>" } }
              : step,
          ),
        },
      ],
      caseCount: 1,
    };
    serveTest(evil);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(screen.getAllByText("<b>sent</b>").length).toBeGreaterThan(0);
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("b")).toBeNull();
  });

  it("waits for the first GET before deciding the result line", async () => {
    let release: (run: TestRun | null) => void = () => {};
    const pending = new Promise<TestRun | null>((resolve) => {
      release = resolve;
    });
    mockFetch([
      {
        match: (url) => url === testUrl,
        respond: async () => ok({ testRun: await pending }),
      },
    ]);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(screen.queryByText("Not tested yet.")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading test result" })).toBeInTheDocument();
    release(simulatedRun);
    await waitFor(() => expect(screen.getByText("All 2 test cases passed.")).toBeInTheDocument());
  });

  it("no replay section without a run or with a run that has no cases", async () => {
    serveTest(null);
    const first = renderWithQuery(<TestPanel flow={flow} />);
    await screen.findByText("Not tested yet.");
    expect(screen.queryByText("Replay of the test run")).not.toBeInTheDocument();
    first.unmount();

    serveTest(limitRun);
    renderWithQuery(<TestPanel flow={flow} />);
    await screen.findByText("The test stopped because the flow made too much data in the simulation.");
    expect(screen.queryByText("Replay of the test run")).not.toBeInTheDocument();
  });

  it("places the replay between the summary card and Branches, on load at the final state, paused", async () => {
    serveTest(simulatedRun);
    renderWithQuery(<TestPanel flow={flow} />);
    expect(await screen.findByRole("heading", { level: 3, name: "Replay of the test run" })).toBeInTheDocument();
    const order = Array.from(document.querySelectorAll("[data-test-section]")).map((el) =>
      el.getAttribute("data-test-section"),
    );
    expect(order.indexOf("summary")).toBeLessThan(order.indexOf("replay"));
    expect(order.indexOf("replay")).toBeLessThan(order.indexOf("branches"));
    expect(screen.getByTestId("replay-progress").textContent).toBe("Finished");
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("after Run test succeeds the new run replays from step 1", async () => {
    serveTest(partialRun, simulatedRun);
    renderWithQuery(<TestPanel flow={flow} />);
    await screen.findByRole("heading", { level: 3, name: "Replay of the test run" });
    expect(screen.getByTestId("replay-progress").textContent).toBe("Finished");

    fireEvent.click(screen.getByRole("button", { name: "Run test again" }));
    await screen.findByText("All 2 test cases passed.");
    await waitFor(() => expect(screen.getByTestId("replay-progress").textContent).toMatch(/^Step 1 of \d+$/));
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("R4b-1: autoplays the new run while the flow-detail refetch is still pending", async () => {
    let releaseDetail: (() => void) | null = null;
    let detailCalls = 0;
    const flowUrl = `/api/flows/${flow.id}`;
    mockFetch([
      { match: (url) => url === testUrl, respond: () => ok({ testRun: partialRun }) },
      { method: "POST", match: (url) => url === testUrl, respond: () => ok({ testRun: simulatedRun }, 201) },
      {
        match: (url) => url === flowUrl,
        respond: () => {
          detailCalls += 1;
          if (detailCalls === 1) return ok(flow);
          // The refetch after "Run test" stays pending until the test releases it.
          return new Promise((resolve) => {
            releaseDetail = () => resolve(ok(flow));
          });
        },
      },
    ]);
    // The flow page keeps the flow-detail query mounted (FlowView), so the
    // invalidation in useRunTest waits for a real round trip.
    function DetailObserver() {
      const detail = useFlow(flow.id);
      return <p data-testid="detail-status">{detail.isFetching ? "fetching" : "idle"}</p>;
    }
    renderWithQuery(
      <>
        <DetailObserver />
        <TestPanel flow={flow} />
      </>,
    );
    await screen.findByRole("heading", { level: 3, name: "Replay of the test run" });
    await waitFor(() => expect(screen.getByTestId("detail-status").textContent).toBe("idle"));
    expect(screen.getByTestId("replay-progress").textContent).toBe("Finished");

    fireEvent.click(screen.getByRole("button", { name: "Run test again" }));
    await screen.findByText("All 2 test cases passed.");
    await waitFor(() => expect(detailCalls).toBe(2));
    expect(screen.getByTestId("detail-status").textContent).toBe("fetching");
    expect(screen.getByTestId("replay-progress").textContent).toMatch(/^Step 1 of \d+$/);
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    (releaseDetail as (() => void) | null)?.();
    await waitFor(() => expect(screen.getByTestId("detail-status").textContent).toBe("idle"));
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("does not autoplay when Run test returns the run already shown", async () => {
    serveTest(simulatedRun, simulatedRun);
    renderWithQuery(<TestPanel flow={flow} />);
    await screen.findByRole("heading", { level: 3, name: "Replay of the test run" });
    fireEvent.click(screen.getByRole("button", { name: "Run test again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Run test again" })).not.toBeDisabled());
    expect(screen.getByTestId("replay-progress").textContent).toBe("Finished");
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("R4-6: never fetches the test run for a flow that is not ready", async () => {
    const fetchMock = serveTest(simulatedRun);
    renderWithQuery(<TestPanel flow={{ ...flow, status: "generating" }} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Run test" })).toBeInTheDocument());
    expect(fetchMock.mock.calls.some(([input]) => String(input) === testUrl)).toBe(false);
  });
});
