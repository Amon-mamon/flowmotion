import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { RecommendationsList } from "@/features/analysis/components/recommendations-list";
import { doneRecommendations } from "@/features/analysis/fixtures";
import type { Recommendation } from "@/features/analysis/schemas";
import { flowId } from "@/features/flows/fixtures";
import { fail, mockFetch, ok, renderWithQuery } from "@/features/test-utils/render";

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockReset();
  window.localStorage.clear();
});

const base = doneRecommendations[0]!;
const rec = (overrides: Partial<Recommendation>): Recommendation => ({ ...base, ...overrides });
const card = () => within(document.querySelector(`[data-recommendation="${base.id}"]`) as HTMLElement);
const SHA = "abc1234def5678900000000000000000000000ab";
const PROJECT_ID = "proj/1";
const listProps = { projectId: PROJECT_ID, analysisCommitSha: SHA };

type Flows = Recommendation["flows"];
const n8nFlow = (status: Flows[number]["status"], n: number): Flows => [{ platform: "n8n", flowId: flowId(n), status }];

/** Opens the Generate pop-up from the card. */
async function openPicker() {
  fireEvent.click(card().getByRole("button", { name: "Generate flow" }));
  return screen.findByRole("dialog");
}

/** Opens the pop-up and presses "Generate for n8n". */
async function generateForN8n() {
  const dialog = await openPicker();
  fireEvent.click(within(dialog).getByRole("button", { name: "Generate for n8n" }));
  return dialog;
}

const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body)) as unknown;

describe("recommendation card action area (D-42, D-133)", () => {
  it("has no checkbox, no selected state, and no selected bar", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(document.querySelector("input")).toBeNull();
    expect(document.querySelector("[data-selected]")).toBeNull();
    expect(screen.queryByText(/\d+ selected/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("selected-count")).not.toBeInTheDocument();
    // One button per card, never a bulk Generate.
    expect(screen.getAllByRole("button", { name: "Generate flow" })).toHaveLength(doneRecommendations.length);
    expect(
      screen.getByText("Each flow is generated on its own. You can generate up to 30 flows per day."),
    ).toBeInTheDocument();
  });

  it("flows []: no row, an enabled Generate flow with no hint and no link", () => {
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: [] })]} {...listProps} />);
    const button = card().getByRole("button", { name: "Generate flow" });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-describedby");
    expect(card().queryByRole("link")).not.toBeInTheDocument();
    expect(document.querySelector("[data-flow-row]")).toBeNull();
  });

  it("n8n ready: the row n8n · Flow ready · View and no Generate flow", () => {
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: n8nFlow("ready", 2) })]} {...listProps} />);
    const row = document.querySelector('[data-flow-row="n8n"]') as HTMLElement;
    expect(row.textContent).toBe("Platform: n8n·Flow ready·View");
    expect(within(row).getByText("Flow ready")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "View n8n flow" })).toHaveAttribute("href", `/flows/${flowId(2)}`);
    expect(card().queryByRole("button")).not.toBeInTheDocument();
  });

  it("n8n generating: the row n8n · Generating · View progress with a spinner and no button", () => {
    renderWithQuery(
      <RecommendationsList recommendations={[rec({ flows: n8nFlow("generating", 1) })]} {...listProps} />,
    );
    const row = document.querySelector('[data-flow-row="n8n"]') as HTMLElement;
    expect(row.textContent).toBe("Platform: n8n·Generating·View progress");
    expect(row.querySelector(".animate-spin")).not.toBeNull();
    expect(within(row).getByRole("link", { name: "View n8n flow progress" })).toHaveAttribute(
      "href",
      `/flows/${flowId(1)}`,
    );
    expect(card().queryByRole("button")).not.toBeInTheDocument();
  });

  it("n8n failed: the row n8n · Last attempt failed · View details and Generate flow; n8n is preselected", async () => {
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: n8nFlow("failed", 12) })]} {...listProps} />);
    const row = document.querySelector('[data-flow-row="n8n"]') as HTMLElement;
    expect(row.textContent).toBe("Platform: n8n·Last attempt failed·View details");
    expect(within(row).getByRole("link", { name: "View n8n flow details" })).toHaveAttribute(
      "href",
      `/flows/${flowId(12)}`,
    );
    expect(card().queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(card().queryByText("The last attempt did not produce a flow.")).not.toBeInTheDocument();
    const dialog = await openPicker();
    const n8n = within(dialog).getByRole("radio", { name: /^n8n/ });
    expect(n8n).toHaveAttribute("aria-checked", "true");
    expect(n8n).not.toHaveAttribute("aria-disabled");
  });

  it("ignores the deprecated status and flowId (flows decides)", () => {
    renderWithQuery(
      <RecommendationsList
        recommendations={[rec({ status: "generated", flowId: flowId(3), flows: [] })]}
        {...listProps}
      />,
    );
    expect(card().getByRole("button", { name: "Generate flow" })).toBeEnabled();
    expect(card().queryByText("Flow ready")).not.toBeInTheDocument();
  });
});

describe("Generate flow opens the platform pop-up (Phase 5a, OC-26)", () => {
  it("Generate flow opens the pop-up and sends no request", async () => {
    const fetchMock = mockFetch([]);
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: [] })]} {...listProps} />);
    const dialog = await openPicker();
    expect(within(dialog).getByText("Choose a platform")).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it("Generate for n8n posts once, shows Starting…, saves the choice after 202, and goes to the new flow", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = mockFetch([
      {
        method: "POST",
        match: (u) => u === "/api/recommendations/generate",
        respond: async () => {
          await gate;
          return ok({ flowIds: [flowId(7)] }, 202);
        },
      },
    ]);
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: [] })]} {...listProps} />);
    const dialog = await generateForN8n();
    expect(await within(dialog).findByRole("button", { name: "Starting…" })).toBeDisabled();
    expect(window.localStorage.getItem(`fm:platform:${PROJECT_ID}`)).toBeNull();
    release();
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/flows/${flowId(7)}`));
    const sent = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(sent).toHaveLength(1);
    expect(sent[0]![1]?.body).toBe(`{"recommendationIds":["${base.id}"],"platform":"n8n"}`);
    expect(window.localStorage.getItem(`fm:platform:${PROJECT_ID}`)).toBe("n8n");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("a double-click on Generate for n8n posts { recommendationIds: [id], platform } exactly once and navigates", async () => {
    const fetchMock = mockFetch([
      {
        method: "POST",
        match: (u) => u === "/api/recommendations/generate",
        respond: () => ok({ flowIds: [flowId(7)] }, 202),
      },
    ]);
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: [] })]} {...listProps} />);
    const dialog = await openPicker();
    const button = within(dialog).getByRole("button", { name: "Generate for n8n" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/flows/${flowId(7)}`));
    const sent = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => bodyOf(init));
    expect(sent).toEqual([{ recommendationIds: [base.id], platform: "n8n" }]);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("after a failed flow, Generate flow posts the same body and navigates to the new flow", async () => {
    const fetchMock = mockFetch([
      {
        method: "POST",
        match: (u) => u === "/api/recommendations/generate",
        respond: () => ok({ flowIds: [flowId(8)] }, 202),
      },
    ]);
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: n8nFlow("failed", 12) })]} {...listProps} />);
    await generateForN8n();
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/flows/${flowId(8)}`));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(bodyOf(post[1])).toEqual({ recommendationIds: [base.id], platform: "n8n" });
  });

  it("Cancel and Esc close the pop-up without a request", async () => {
    const fetchMock = mockFetch([]);
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: [] })]} {...listProps} />);
    let dialog = await openPicker();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    dialog = await openPicker();
    await act(async () => {
      fireEvent.keyDown(dialog, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it("a failed start shows a plain notice inside the pop-up", async () => {
    mockFetch([{ method: "POST", match: () => true, respond: () => fail("INTERNAL", "boom", 500) }]);
    renderWithQuery(<RecommendationsList recommendations={[rec({ flows: [] })]} {...listProps} />);
    const dialog = await generateForN8n();
    expect(await within(dialog).findByText("Could not start generation. Try again.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});

const GENERATE_URL = "/api/recommendations/generate";
const REFRESH_NOTICE =
  "Flow Motion needs to re-check which repositories you can access on GitHub. This happens at least once a day.";

function renderNew(commitSha: string | null = SHA) {
  return renderWithQuery(
    <RecommendationsList
      recommendations={[rec({ flows: [] })]}
      projectId={PROJECT_ID}
      analysisCommitSha={commitSha}
    />,
  );
}

const posts = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");

describe("generate errors inside the pop-up (OC-4, Phase 5a)", () => {
  const cases: { code: string; message: string; status: number; notice: string; text: string }[] = [
    {
      code: "VALIDATION_ERROR",
      message: "A flow for n8n already exists for this recommendation.",
      status: 400,
      notice: "generate-validation",
      text: "A flow for n8n already exists for this recommendation.",
    },
    {
      code: "VALIDATION_ERROR",
      message: "Can't build this on n8n. Needs branching.",
      status: 400,
      notice: "generate-validation",
      text: "Can't build this on n8n. Needs branching.",
    },
    {
      code: "VALIDATION_ERROR",
      message: "Make is coming soon. Choose an available platform.",
      status: 400,
      notice: "generate-validation",
      text: "Make is coming soon. Choose an available platform.",
    },
    {
      code: "VALIDATION_ERROR",
      message: "A flow already exists for this recommendation.",
      status: 400,
      notice: "generate-validation",
      text: "A flow already exists for this recommendation.",
    },
    {
      code: "VALIDATION_ERROR",
      message: "Reconnect GitHub to generate flows",
      status: 400,
      notice: "generate-validation",
      text: "Reconnect GitHub to generate flows",
    },
    {
      code: "DAILY_CAP_REACHED",
      message: "cap",
      status: 429,
      notice: "generate-daily-cap",
      text: "Daily limit reached (30 flows per day). It resets at 00:00 UTC.",
    },
    {
      code: "GITHUB_REFRESH_REQUIRED",
      message: "refresh",
      status: 403,
      notice: "refresh-access",
      text: REFRESH_NOTICE,
    },
    {
      code: "RATE_LIMITED",
      message: "slow down",
      status: 429,
      notice: "generate-rate-limited",
      text: "Too many requests, try again in a minute",
    },
    {
      code: "INTERNAL",
      message: "boom",
      status: 500,
      notice: "generate-error",
      text: "Could not start generation. Try again.",
    },
    {
      code: "NOT_FOUND",
      message: "Not found",
      status: 404,
      notice: "generate-error",
      text: "Could not start generation. Try again.",
    },
  ];

  for (const c of cases) {
    it(`${c.code} (${c.status}) "${c.message}" shows its notice inside the pop-up and does not navigate`, async () => {
      mockFetch([{ method: "POST", match: (u) => u === GENERATE_URL, respond: () => fail(c.code, c.message, c.status) }]);
      renderNew();
      const dialog = await generateForN8n();
      expect(await within(dialog).findByText(c.text)).toBeInTheDocument();
      expect(dialog.querySelector(`[data-notice="${c.notice}"]`)).not.toBeNull();
      expect(push).not.toHaveBeenCalled();
    });
  }

  it("GITHUB_REFRESH_REQUIRED shows the Refresh repository access link", async () => {
    mockFetch([{ method: "POST", match: () => true, respond: () => fail("GITHUB_REFRESH_REQUIRED", "x", 403) }]);
    renderNew();
    const dialog = await generateForN8n();
    expect(await within(dialog).findByRole("link", { name: "Refresh repository access" })).toHaveAttribute(
      "href",
      "/api/github/authorize",
    );
  });

  it("a network failure shows the generic notice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    renderNew();
    const dialog = await generateForN8n();
    expect(await within(dialog).findByText("Could not start generation. Try again.")).toBeInTheDocument();
  });

  it("closing the pop-up clears its error; the card shows no notice", async () => {
    mockFetch([{ method: "POST", match: () => true, respond: () => fail("INTERNAL", "boom", 500) }]);
    renderNew();
    const dialog = await generateForN8n();
    await within(dialog).findByText("Could not start generation. Try again.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.querySelector("[data-notice]")).toBeNull();
  });
});

describe("stale-analysis dialog (OC-5)", () => {
  const TITLE = "This analysis is out of date";
  const BODY_PREFIX = "New commits were pushed after this analysis. The flow would be built from the analyzed commit";

  function staleThen(second: () => ReturnType<typeof ok> | ReturnType<typeof fail>) {
    let calls = 0;
    return mockFetch([
      {
        method: "POST",
        match: (u) => u === GENERATE_URL,
        respond: () => {
          calls += 1;
          return calls === 1 ? fail("PROJECT_STALE_ANALYSIS", "stale", 409) : second();
        },
      },
    ]);
  }

  it("a 409 stale envelope opens the dialog with the exact title, body, and 7-character sha; no inline notice", async () => {
    staleThen(() => ok({ flowIds: [flowId(9)] }, 202));
    renderNew();
    await generateForN8n();
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveAccessibleName(TITLE);
    // The platform pop-up closes when the stale dialog opens.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(window.localStorage.getItem(`fm:platform:${PROJECT_ID}`)).toBeNull();
    expect(within(dialog).getByText(SHA.slice(0, 7))).toHaveClass("font-mono");
    expect(dialog.textContent).toContain(`${BODY_PREFIX} ${SHA.slice(0, 7)}.`);
    expect(document.querySelector("[data-notice]")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("the body ends without a sha when the analysis commitSha is null", async () => {
    staleThen(() => ok({ flowIds: [flowId(9)] }, 202));
    renderNew(null);
    await generateForN8n();
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(`${BODY_PREFIX}.`)).toBeInTheDocument();
  });

  it("Generate anyway posts allowStale once, closes the dialog, and navigates", async () => {
    const fetchMock = staleThen(() => ok({ flowIds: [flowId(9)] }, 202));
    renderNew();
    await generateForN8n();
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Generate anyway" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/flows/${flowId(9)}`));
    const sent = posts(fetchMock).map(([, init]) => JSON.parse(String(init?.body)) as unknown);
    expect(sent).toEqual([
      { recommendationIds: [base.id], platform: "n8n" },
      { recommendationIds: [base.id], allowStale: true, platform: "n8n" },
    ]);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(window.localStorage.getItem(`fm:platform:${PROJECT_ID}`)).toBe("n8n");
  });

  it("a double-click on Generate anyway sends exactly one allowStale POST (R3bu-1)", async () => {
    const fetchMock = staleThen(() => ok({ flowIds: [flowId(9)] }, 202));
    renderNew();
    await generateForN8n();
    const button = within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Generate anyway" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/flows/${flowId(9)}`));
    const sent = posts(fetchMock).map(([, init]) => JSON.parse(String(init?.body)) as unknown);
    expect(sent).toEqual([
      { recommendationIds: [base.id], platform: "n8n" },
      { recommendationIds: [base.id], allowStale: true, platform: "n8n" },
    ]);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("an error from Generate anyway shows through the card notice", async () => {
    staleThen(() => fail("DAILY_CAP_REACHED", "cap", 429));
    renderNew();
    await generateForN8n();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Generate anyway" }));
    expect(
      await card().findByText("Daily limit reached (30 flows per day). It resets at 00:00 UTC."),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("Re-analyze links to the project page", async () => {
    staleThen(() => ok({ flowIds: [flowId(9)] }, 202));
    renderNew();
    await generateForN8n();
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("link", { name: "Re-analyze" })).toHaveAttribute(
      "href",
      `/projects/${encodeURIComponent(PROJECT_ID)}`,
    );
  });

  it("Esc closes the dialog without a request", async () => {
    const fetchMock = staleThen(() => ok({ flowIds: [flowId(9)] }, 202));
    renderNew();
    await generateForN8n();
    const dialog = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.keyDown(dialog, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(posts(fetchMock)).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
  });
});
