import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TestCaseCard } from "@/features/flows/components/test-case-card";
import { bugRun, simulatedRun } from "@/features/flows/fixtures";
import type { TestCaseResult, TestStepResult } from "@/schemas/test-run";

const passedCase = simulatedRun.cases[0]!;
const failedCase = bugRun.cases[0]!;

const withStep = (testCase: TestCaseResult, index: number, step: TestStepResult): TestCaseResult => ({
  ...testCase,
  steps: testCase.steps.map((current, position) => (position === index ? step : current)),
});

const header = (name: RegExp = /Sample run/) => screen.getByRole("button", { name });
const body = (id = "test-case-case-1-body") => document.getElementById(id) as HTMLElement;

/** Passed cases start collapsed, so open the case before looking inside it. */
function expand(name?: RegExp) {
  if (header(name).getAttribute("aria-expanded") === "false") fireEvent.click(header(name));
}

describe("TestCaseCard (design.md, Phase 4 Test tab)", () => {
  it("a passed case starts collapsed and shows Passed", () => {
    render(<TestCaseCard testCase={passedCase} />);
    expect(screen.getByText("Passed")).toBeInTheDocument();
    expect(header()).toHaveAttribute("aria-expanded", "false");
    expect(body()).toHaveAttribute("hidden");

    fireEvent.click(header());
    expect(header()).toHaveAttribute("aria-expanded", "true");
    expect(body()).not.toHaveAttribute("hidden");
  });

  it("a failed case starts expanded and shows the status words and problems", () => {
    render(<TestCaseCard testCase={failedCase} />);
    expect(header()).toHaveAttribute("aria-expanded", "true");
    expect(body()).not.toHaveAttribute("hidden");
    expect(screen.getByText("Problems found")).toBeInTheDocument();
    expect(screen.getByText("Ran")).toBeInTheDocument();
    expect(screen.getByText("Problem")).toBeInTheDocument();
    expect(screen.getAllByText("Not reached")).toHaveLength(2);

    const error = screen.getByText(
      "Reads $json.start_date but the data it receives has no such field. Webhook data is under $json.body.",
    );
    expect(error.closest("p")).toHaveAttribute("data-severity", "error");
    const warning = screen.getByText("Reads body.start_date, but your app's code uses startDate.");
    expect(warning.closest("p")).toHaveAttribute("data-severity", "warning");
  });

  it("shows the stopped note and the short node type", () => {
    render(<TestCaseCard testCase={{ ...passedCase, stopped: true }} />);
    expect(screen.getByText(/Stopped on purpose/)).toBeInTheDocument();
    expect(screen.getAllByText("if")).toHaveLength(1);
    expect(screen.getByText("webhook")).toBeInTheDocument();
    expect(screen.getByText("emailSend")).toBeInTheDocument();
    expect(screen.getByText("respondToWebhook")).toBeInTheDocument();
  });

  it("shows items and the taken branches", () => {
    render(<TestCaseCard testCase={passedCase} />);
    expect(screen.getAllByText("Items: 1 in, 1 out")).toHaveLength(4);
    expect(screen.getByText("Took: true")).toBeInTheDocument();
  });

  it("renders the action box, its fields, and the not-sent line", () => {
    render(<TestCaseCard testCase={passedCase} />);
    expect(screen.getByText("Would send an email to YOUR_TEAM_EMAIL")).toBeInTheDocument();
    expect(screen.getByText("Subject")).toBeInTheDocument();
    expect(screen.getByText("Your receipt")).toBeInTheDocument();
    expect(screen.getAllByText("Nothing was sent.")).toHaveLength(2);
  });

  it("renders a read action with the repeat count and the sample-rows line", () => {
    const readStep: TestStepResult = {
      ...passedCase.steps[2]!,
      action: {
        kind: "read",
        text: "Would read rows from Orders in SHEET",
        fields: [{ name: "Row", value: "1" }],
        count: 2,
      },
    };
    render(<TestCaseCard testCase={withStep(passedCase, 2, readStep)} />);
    expect(screen.getByText("Would read rows from Orders in SHEET (2 times)")).toBeInTheDocument();
    expect(screen.getByText("Sample rows were used instead.")).toBeInTheDocument();
    expect(screen.getByText("Row")).toBeInTheDocument();
  });

  it("Show data toggles the previews with aria-expanded", () => {
    render(<TestCaseCard testCase={passedCase} />);
    expand();
    const step = document.querySelector('[data-step-position="3"]') as HTMLElement;
    const panel = document.getElementById("test-case-case-1-step-3-data") as HTMLElement;
    const toggle = within(step).getByRole("button", { name: "Show data" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("hidden");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).not.toHaveAttribute("hidden");
    expect(within(step).getByText("Input (1 item)")).toBeInTheDocument();
    expect(within(step).getByText("Output (1 item)")).toBeInTheDocument();
    expect(within(step).getByLabelText("Input preview")).toHaveTextContent('{ "order_id": 1042, "paid": true }');
    expect(within(step).getByRole("button", { name: "Hide data" })).toHaveAttribute("aria-expanded", "true");
  });

  it("R4-5: Show data ids are unique across cases and each toggle controls its own case", () => {
    const second: TestCaseResult = { ...failedCase, id: "case-2", name: "Second case" };
    render(
      <ol>
        <TestCaseCard testCase={{ ...failedCase, id: "case-1" }} />
        <TestCaseCard testCase={second} />
      </ol>,
    );
    const ids = Array.from(document.querySelectorAll("[id]"))
      .map((element) => element.id)
      .filter((id) => id.endsWith("-data"));
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);
    const toggles = screen.getAllByRole("button", { name: "Show data" });
    for (const toggle of toggles) {
      const controlled = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
      expect(controlled).not.toBeNull();
      expect(toggle.closest("[data-test-case]")).toBe(controlled!.closest("[data-test-case]"));
    }
  });

  it("a reached step with no preview kept says so", () => {
    const noPreview: TestStepResult = { ...passedCase.steps[2]!, input: null, output: null };
    render(<TestCaseCard testCase={withStep(passedCase, 2, noPreview)} />);
    expand();
    const row = document.querySelector('[data-step-position="3"]') as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Show data" }));
    expect(within(row).getAllByText("Preview not kept for this step.")).toHaveLength(2);
  });

  it("a truncated preview shows the cut note", () => {
    const truncated: TestStepResult = {
      ...passedCase.steps[2]!,
      output: { text: "{}", truncated: true, itemCount: 1 },
    };
    render(<TestCaseCard testCase={withStep(passedCase, 2, truncated)} />);
    expand();
    const row = document.querySelector('[data-step-position="3"]') as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Show data" }));
    expect(within(row).getByText("Preview cut to 1,000 characters.")).toBeInTheDocument();
  });

  it("Show sample input reveals the trigger preview", () => {
    render(<TestCaseCard testCase={passedCase} />);
    expand();
    const toggle = screen.getByRole("button", { name: "Show sample input" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Sample input preview")).toHaveTextContent(passedCase.trigger.text);
    expect(screen.getByRole("button", { name: "Hide sample input" })).toBeInTheDocument();
  });

  it("server text with HTML characters stays literal", () => {
    const evil: TestCaseResult = {
      ...passedCase,
      name: "<script>alert(1)</script>",
      trigger: { text: '<img src=x onerror="alert(1)">', truncated: false, itemCount: 1 },
      steps: passedCase.steps.map((step, index) =>
        index === 2 && step.action !== null
          ? { ...step, action: { ...step.action, text: "<b>sent</b>" } }
          : step,
      ),
    };
    render(<TestCaseCard testCase={evil} />);
    expand(/<script>/);
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(screen.getByText("<b>sent</b>")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show sample input" }));
    expect(screen.getByText('<img src=x onerror="alert(1)">')).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("b")).toBeNull();
  });
});
