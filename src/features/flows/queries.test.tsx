import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/features/api/client";
import {
  failedFlows,
  flowId,
  flowSummaries,
  generatingFlow,
  readyFlow,
  simulatedRun,
} from "@/features/flows/fixtures";
import {
  downloadFlowExport,
  exportFilename,
  flowRefetchInterval,
  useFlow,
  useFlows,
  useGenerate,
  useRunTest,
  useTestRun,
} from "@/features/flows/queries";
import { FLOW_STATUSES, type FlowDetail } from "@/features/flows/schemas";
import { PLATFORM_COPY } from "@/features/platforms/platforms";
import { testRunSchema } from "@/schemas/test-run";
import { fail, mockFetch, ok } from "@/features/test-utils/render";

const N8N_FILE = PLATFORM_COPY.n8n.exportFile;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("flowRefetchInterval", () => {
  it.each(FLOW_STATUSES)("%s", (status) => {
    expect(flowRefetchInterval(status)).toBe(status === "generating" ? 2000 : false);
  });

  it("does not poll before the first response", () => {
    expect(flowRefetchInterval(undefined)).toBe(false);
  });
});

describe("useFlow polling", () => {
  const terminals: Record<"ready" | "failed", FlowDetail> = {
    ready: { ...readyFlow, id: generatingFlow.id },
    failed: { ...failedFlows.GENERATION_EXHAUSTED, id: generatingFlow.id },
  };

  it.each(["ready", "failed"] as const)("polls while generating and stops at %s", async (terminal) => {
    const sequence: FlowDetail[] = [generatingFlow, generatingFlow, terminals[terminal]];
    let calls = 0;
    const fetchMock = mockFetch([
      {
        match: (u) => u === `/api/flows/${generatingFlow.id}`,
        respond: () => ok(sequence[Math.min(calls++, sequence.length - 1)]),
      },
    ]);
    const { result } = renderHook(() => useFlow(generatingFlow.id, { pollIntervalMs: 10 }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.data?.status).toBe(terminal));
    const callsAtTerminal = fetchMock.mock.calls.length;
    expect(callsAtTerminal).toBe(3);
    await sleep(80);
    expect(fetchMock.mock.calls.length).toBe(callsAtTerminal);
  });

  it("does not poll after an error", async () => {
    const fetchMock = mockFetch([{ match: () => true, respond: () => fail("INTERNAL", "x", 500) }]);
    const { result } = renderHook(() => useFlow(generatingFlow.id, { pollIntervalMs: 10 }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    await sleep(60);
    expect(fetchMock.mock.calls.length).toBe(1);
  });

  it("a response that does not match the DTO is an error, not a crash", async () => {
    mockFetch([{ match: () => true, respond: () => ok({ ...readyFlow, nodes: "nope" }) }]);
    const { result } = renderHook(() => useFlow(readyFlow.id), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as ApiError).code).toBe("INVALID_RESPONSE");
  });
});

describe("useFlows", () => {
  it("returns the flow summaries", async () => {
    mockFetch([{ match: (u) => u === "/api/flows", respond: () => ok({ flows: flowSummaries }) }]);
    const { result } = renderHook(() => useFlows(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data).toEqual(flowSummaries));
  });
});

describe("useTestRun", () => {
  it("loads the newest run once, validates it, and does not poll", async () => {
    const fetchMock = mockFetch([
      {
        match: (u) => u === `/api/flows/${readyFlow.id}/test`,
        respond: () => ok({ testRun: simulatedRun }),
      },
    ]);
    const { result } = renderHook(() => useTestRun(readyFlow.id), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data).toEqual({ testRun: simulatedRun }));
    await sleep(60);
    expect(fetchMock.mock.calls.filter(([u]) => u === `/api/flows/${readyFlow.id}/test`)).toHaveLength(1);
  });

  it("waits until it is enabled", async () => {
    const fetchMock = mockFetch([
      {
        match: (u) => u === `/api/flows/${readyFlow.id}/test`,
        respond: () => ok({ testRun: simulatedRun }),
      },
    ]);
    const { result } = renderHook(() => useTestRun(readyFlow.id, false), { wrapper: wrapper() });
    await sleep(40);
    expect(result.current.fetchStatus).toBe("idle");
    expect(fetchMock.mock.calls).toHaveLength(0);
  });

  it("a response that does not match the DTO is an error, not a crash", async () => {
    mockFetch([
      { match: (u) => u === `/api/flows/${readyFlow.id}/test`, respond: () => ok({ testRun: { nope: true } }) },
    ]);
    const { result } = renderHook(() => useTestRun(readyFlow.id), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as ApiError).code).toBe("INVALID_RESPONSE");
  });

  it("keeps an action field value containing <b> as literal text", async () => {
    const evilRun = testRunSchema.parse({
      ...simulatedRun,
      cases: simulatedRun.cases.map((testCase, index) =>
        index === 0
          ? {
              ...testCase,
              steps: testCase.steps.map((step) =>
                step.action === null
                  ? step
                  : { ...step, action: { ...step.action, fields: [{ name: "Text", value: "<b>x</b>" }] } },
              ),
            }
          : testCase,
      ),
    });
    mockFetch([
      { match: (u) => u === `/api/flows/${readyFlow.id}/test`, respond: () => ok({ testRun: evilRun }) },
    ]);
    const { result } = renderHook(() => useTestRun(readyFlow.id), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data?.testRun?.id).toBe(simulatedRun.id));
    const value = result.current.data!.testRun!.cases[0]!.steps[2]!.action!.fields[0]!.value;
    expect(value).toBe("<b>x</b>");
    const { container } = render(<p>{value}</p>);
    expect(container.textContent).toBe("<b>x</b>");
    expect(container.querySelector("b")).toBeNull();
  });
});

describe("useRunTest", () => {
  it("posts once, writes the run into the test cache, and refreshes the flow and the list", async () => {
    const testUrl = `/api/flows/${readyFlow.id}/test`;
    const fetchMock = mockFetch([
      { match: (u) => u === `/api/flows/${readyFlow.id}`, respond: () => ok(readyFlow) },
      { match: (u) => u === "/api/flows", respond: () => ok({ flows: flowSummaries }) },
      { match: (u) => u === testUrl, respond: () => ok({ testRun: null }) },
      { method: "POST", match: (u) => u === testUrl, respond: () => ok({ testRun: simulatedRun }, 201) },
    ]);
    const { result } = renderHook(
      () => ({ flow: useFlow(readyFlow.id), list: useFlows(), test: useTestRun(readyFlow.id), run: useRunTest(readyFlow.id) }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.test.data).toEqual({ testRun: null }));

    result.current.run.mutate();
    await waitFor(() => expect(result.current.run.isSuccess).toBe(true));

    expect(result.current.test.data).toEqual({ testRun: simulatedRun });
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([u]) => u === `/api/flows/${readyFlow.id}`)).toHaveLength(2);
      expect(fetchMock.mock.calls.filter(([u]) => u === "/api/flows")).toHaveLength(2);
    });
  });

  it("leaves the caches alone on an error envelope", async () => {
    const testUrl = `/api/flows/${readyFlow.id}/test`;
    const fetchMock = mockFetch([
      { match: (u) => u === testUrl, respond: () => ok({ testRun: simulatedRun }) },
      { method: "POST", match: (u) => u === testUrl, respond: () => fail("RATE_LIMITED", "slow down", 429) },
    ]);
    const { result } = renderHook(() => ({ test: useTestRun(readyFlow.id), run: useRunTest(readyFlow.id) }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.test.data).toEqual({ testRun: simulatedRun }));
    result.current.run.mutate();
    await waitFor(() => expect(result.current.run.isError).toBe(true));
    expect((result.current.run.error as ApiError).code).toBe("RATE_LIMITED");
    expect(result.current.test.data).toEqual({ testRun: simulatedRun });
    expect(fetchMock.mock.calls.filter(([u]) => u === testUrl)).toHaveLength(2);
  });
});

describe("useGenerate", () => {
  it("POSTs one recommendation id with the chosen platform and returns the flow ids (Phase 5a)", async () => {
    const fetchMock = mockFetch([
      {
        method: "POST",
        match: (u) => u === "/api/recommendations/generate",
        respond: () => ok({ flowIds: [flowId(1)] }, 202),
      },
    ]);
    const { result } = renderHook(() => useGenerate(), { wrapper: wrapper() });
    result.current.mutate({ recommendationId: readyFlow.recommendationId, platform: "n8n" });
    await waitFor(() => expect(result.current.data).toEqual({ flowIds: [flowId(1)] }));
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      recommendationIds: [readyFlow.recommendationId],
      platform: "n8n",
    });
  });

  it("sends allowStale only when asked", async () => {
    const fetchMock = mockFetch([
      { method: "POST", match: () => true, respond: () => ok({ flowIds: [flowId(1)] }, 202) },
    ]);
    const { result } = renderHook(() => useGenerate(), { wrapper: wrapper() });
    result.current.mutate({ recommendationId: readyFlow.recommendationId, platform: "n8n", allowStale: true });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({
      recommendationIds: [readyFlow.recommendationId],
      allowStale: true,
      platform: "n8n",
    });
  });
});

describe("downloadFlowExport", () => {
  it("accepts only the promised file name shape", () => {
    expect(exportFilename('attachment; filename="notify-slack.n8n.json"', N8N_FILE)).toBe("notify-slack.n8n.json");
    expect(exportFilename('attachment; filename="../../evil.sh"', N8N_FILE)).toBe("flow.n8n.json");
    expect(exportFilename('attachment; filename="<b>x</b>.n8n.json"', N8N_FILE)).toBe("flow.n8n.json");
    expect(exportFilename('attachment; filename="notify-slack.json"', N8N_FILE)).toBe("flow.n8n.json");
    expect(exportFilename(null, N8N_FILE)).toBe("flow.n8n.json");
  });

  it("uses the platform's extension and fallback name, not only n8n's (R5a-8)", () => {
    const blueprint = { extension: ".blueprint.json", fallback: "scenario.blueprint.json" };
    expect(exportFilename('attachment; filename="notify-slack.blueprint.json"', blueprint)).toBe(
      "notify-slack.blueprint.json",
    );
    expect(exportFilename('attachment; filename="notify-slack.n8n.json"', blueprint)).toBe("scenario.blueprint.json");
    // The dots in the extension are literal, not "any character".
    expect(exportFilename('attachment; filename="notify-slackxblueprintxjson"', blueprint)).toBe(
      "scenario.blueprint.json",
    );
    expect(exportFilename(null, blueprint)).toBe("scenario.blueprint.json");
  });

  it("saves the response body as a file", async () => {
    const body = JSON.stringify({ name: "x" }, null, 2);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(body, {
            status: 200,
            headers: { "Content-Disposition": 'attachment; filename="x.n8n.json"' },
          }),
      ),
    );
    const blobs: Blob[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          blobs.push(blob);
          return "blob:x";
        },
        revokeObjectURL: vi.fn(),
      }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await expect(downloadFlowExport(readyFlow.id, N8N_FILE)).resolves.toEqual({ filename: "x.n8n.json" });
    expect(click).toHaveBeenCalledTimes(1);
    expect(await blobs[0]!.text()).toBe(body);
    // The temporary link does not stay in the page.
    expect(document.querySelector("a[download]")).toBeNull();
  });

  it("throws the API error for an envelope failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ok: false, error: { code: "EXPORT_NOT_VALID", message: "no" } }), {
            status: 409,
          }),
      ),
    );
    await expect(downloadFlowExport(readyFlow.id, N8N_FILE)).rejects.toMatchObject({ code: "EXPORT_NOT_VALID", status: 409 });
  });

  it("maps a non-JSON failure and a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 502 })));
    await expect(downloadFlowExport(readyFlow.id, N8N_FILE)).rejects.toMatchObject({ code: "INTERNAL" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    await expect(downloadFlowExport(readyFlow.id, N8N_FILE)).rejects.toMatchObject({ code: "NETWORK" });
  });
});
