import { describe, expect, it } from "vitest";

import { replayIfFlow, replayIfRun } from "@/features/flows/fixtures";
import type { TestCaseResult } from "@/schemas/test-run";

import {
  edgeVisual,
  initialReplayState,
  nodeVisual,
  phaseDuration,
  replayReducer,
  type ReplayAction,
  type ReplayPhase,
  type ReplayState,
} from "./machine";
import { buildReplayTimeline, type ReplayTimeline } from "./timeline";

const caseOf = (index: number): TestCaseResult => {
  const testCase = replayIfRun.cases[index];
  if (testCase === undefined) throw new Error("missing case");
  return testCase;
};

/** 3 beats: webhook → is_paid (both with a taken edge) → send_receipt (last). */
const timeline = buildReplayTimeline(replayIfFlow, caseOf(0));

/** A timeline whose beats have the given numbers of taken edges (only `takenEdgeIds` matters to the reducer). */
function fakeTimeline(taken: number[]): ReplayTimeline {
  return {
    ...timeline,
    beats: taken.map((count, index) => ({
      ...timeline.beats[0]!,
      index,
      takenEdgeIds: Array.from({ length: count }, (_, edge) => `e${index}-${edge}`),
    })),
  };
}

const state = (overrides: Partial<ReplayState> = {}): ReplayState => ({
  beat: 1,
  phase: "running",
  playing: true,
  speed: 1,
  selectedKey: null,
  reducedMotion: false,
  ...overrides,
});

describe("phaseDuration", () => {
  it("is 600 / 400 / 500 ms at 1x and halved at 2x; done has none", () => {
    expect([phaseDuration("running", 1), phaseDuration("settled", 1), phaseDuration("travel", 1)]).toEqual([600, 400, 500]);
    expect([phaseDuration("running", 2), phaseDuration("settled", 2), phaseDuration("travel", 2)]).toEqual([300, 200, 250]);
    expect(phaseDuration("done", 1)).toBeNull();
    expect(phaseDuration("done", 2)).toBeNull();
  });
});

describe("initialReplayState", () => {
  it("autoplay starts at beat 0 running and playing", () => {
    expect(initialReplayState(timeline, { autoplay: true, reducedMotion: false })).toEqual(
      state({ beat: 0, phase: "running", playing: true }),
    );
  });

  it("without autoplay or under reduced motion it shows the final state, paused", () => {
    const done = state({ beat: 2, phase: "done", playing: false });
    expect(initialReplayState(timeline, { autoplay: false, reducedMotion: false })).toEqual(done);
    expect(initialReplayState(timeline, { autoplay: true, reducedMotion: true })).toEqual({ ...done, reducedMotion: true });
  });

  it("an empty timeline is done", () => {
    expect(initialReplayState(fakeTimeline([]), { autoplay: true, reducedMotion: false })).toMatchObject({
      phase: "done",
      playing: false,
    });
  });
});

describe("replayReducer: every action from every phase", () => {
  const PHASES: ReplayPhase[] = ["running", "settled", "travel", "done"];
  const ACTIONS: { name: string; action: ReplayAction }[] = [
    { name: "tick", action: { type: "tick" } },
    { name: "play", action: { type: "play" } },
    { name: "pause", action: { type: "pause" } },
    { name: "hidden", action: { type: "hidden" } },
    { name: "next", action: { type: "next" } },
    { name: "restart", action: { type: "restart" } },
    { name: "speed", action: { type: "speed", speed: 2 } },
    { name: "select", action: { type: "select", nodeKey: "send_receipt" } },
    { name: "case", action: { type: "case" } },
    { name: "motion", action: { type: "motion", reducedMotion: true } },
  ];

  // Start: beat 1 of 3 (beat 1 has a taken edge), playing unless done, "order_webhook" selected.
  const start = (phase: ReplayPhase) =>
    state({ phase, playing: phase !== "done", selectedKey: phase === "done" ? null : "order_webhook" });

  const done = state({ beat: 2, phase: "done", playing: false });
  const expected: Record<string, Record<ReplayPhase, Partial<ReplayState>>> = {
    tick: {
      running: { phase: "settled" },
      settled: { phase: "travel" },
      travel: { beat: 2, phase: "running" },
      done: {},
    },
    play: {
      running: { selectedKey: null },
      settled: { selectedKey: null },
      travel: { selectedKey: null },
      done: { beat: 0, phase: "running", playing: true },
    },
    pause: { running: { playing: false }, settled: { playing: false }, travel: { playing: false }, done: {} },
    hidden: { running: { playing: false }, settled: { playing: false }, travel: { playing: false }, done: {} },
    next: {
      running: { phase: "settled", playing: false, selectedKey: null },
      settled: { beat: 2, phase: "settled", playing: false, selectedKey: null },
      travel: { beat: 2, phase: "settled", playing: false, selectedKey: null },
      done: {},
    },
    restart: {
      running: { beat: 0, phase: "running", playing: true, selectedKey: null },
      settled: { beat: 0, phase: "running", playing: true, selectedKey: null },
      travel: { beat: 0, phase: "running", playing: true, selectedKey: null },
      done: { beat: 0, phase: "running", playing: true, selectedKey: null },
    },
    speed: { running: { speed: 2 }, settled: { speed: 2 }, travel: { speed: 2 }, done: { speed: 2 } },
    select: {
      running: { playing: false, selectedKey: "send_receipt" },
      settled: { playing: false, selectedKey: "send_receipt" },
      travel: { playing: false, selectedKey: "send_receipt" },
      done: { selectedKey: "send_receipt" },
    },
    case: { running: done, settled: done, travel: done, done },
    motion: {
      running: { phase: "settled", playing: false, reducedMotion: true },
      settled: { playing: false, reducedMotion: true },
      travel: { phase: "settled", playing: false, reducedMotion: true },
      done: { reducedMotion: true },
    },
  };

  for (const { name, action } of ACTIONS) {
    for (const phase of PHASES) {
      it(`${name} from ${phase}`, () => {
        const before = start(phase);
        expect(replayReducer(before, action, timeline)).toEqual({ ...before, ...expected[name]![phase] });
      });
    }
  }
});

describe("replayReducer: rules", () => {
  it("tick skips travel for a beat without taken edges", () => {
    const t = fakeTimeline([1, 0, 1]);
    expect(replayReducer(state({ beat: 1, phase: "settled" }), { type: "tick" }, t)).toEqual(
      state({ beat: 2, phase: "running" }),
    );
  });

  it("tick skips travel for the last beat and ends paused", () => {
    const t = fakeTimeline([1, 1, 1]);
    expect(replayReducer(state({ beat: 2, phase: "settled" }), { type: "tick" }, t)).toEqual(
      state({ beat: 2, phase: "done", playing: false }),
    );
  });

  it("tick is ignored while paused", () => {
    const paused = state({ playing: false });
    expect(replayReducer(paused, { type: "tick" }, timeline)).toBe(paused);
  });

  it("next at the last beat goes to done", () => {
    expect(replayReducer(state({ beat: 2, phase: "settled" }), { type: "next" }, timeline)).toEqual(
      state({ beat: 2, phase: "done", playing: false }),
    );
  });

  it("next on the last beat while running settles it first", () => {
    expect(replayReducer(state({ beat: 2, phase: "running" }), { type: "next" }, timeline)).toEqual(
      state({ beat: 2, phase: "settled", playing: false }),
    );
  });

  it("play from done restarts at beat 0", () => {
    const done = initialReplayState(timeline, { autoplay: false, reducedMotion: false });
    expect(replayReducer(done, { type: "play" }, timeline)).toEqual(state({ beat: 0, phase: "running", playing: true }));
  });

  it("select and hidden pause and keep the beat", () => {
    const playing = state({ beat: 1, phase: "travel" });
    expect(replayReducer(playing, { type: "select", nodeKey: "is_paid" }, timeline)).toEqual(
      state({ beat: 1, phase: "travel", playing: false, selectedKey: "is_paid" }),
    );
    expect(replayReducer(playing, { type: "hidden" }, timeline)).toEqual(
      state({ beat: 1, phase: "travel", playing: false }),
    );
  });

  it("case resets to done, paused, keeping the speed", () => {
    expect(replayReducer(state({ speed: 2, selectedKey: "is_paid" }), { type: "case" }, timeline)).toEqual(
      state({ beat: 2, phase: "done", playing: false, speed: 2 }),
    );
  });

  describe("under reduced motion", () => {
    const reduced = (overrides: Partial<ReplayState> = {}) => state({ reducedMotion: true, playing: false, ...overrides });

    it("play is a no-op", () => {
      for (const phase of ["settled", "done"] as const) {
        const before = reduced({ phase });
        expect(replayReducer(before, { type: "play" }, timeline)).toBe(before);
      }
    });

    it("restart goes to beat 0 settled, paused", () => {
      expect(replayReducer(reduced({ phase: "done", beat: 2 }), { type: "restart" }, timeline)).toEqual(
        reduced({ beat: 0, phase: "settled" }),
      );
    });

    it("next moves one settled beat at a time", () => {
      expect(replayReducer(reduced({ beat: 0, phase: "settled" }), { type: "next" }, timeline)).toEqual(
        reduced({ beat: 1, phase: "settled" }),
      );
    });

    it("tick is ignored", () => {
      const before = state({ reducedMotion: true, phase: "running", playing: true });
      expect(replayReducer(before, { type: "tick" }, timeline)).toBe(before);
    });

    it("no edge is ever pulse", () => {
      for (const phase of ["running", "settled", "travel", "done"] as const) {
        for (let beat = 0; beat < timeline.beats.length; beat++) {
          for (const edge of replayIfFlow.edges) {
            expect(edgeVisual(timeline, reduced({ beat, phase }), edge.id)).not.toBe("pulse");
          }
        }
      }
    });
  });
});

describe("nodeVisual", () => {
  const key = (k: string, s: ReplayState) => nodeVisual(timeline, s, k);

  it("done: reached nodes show their status, not_reached nodes are faded, nothing current", () => {
    const done = state({ beat: 2, phase: "done", playing: false });
    expect(key("order_webhook", done)).toEqual({ state: "passed", current: false });
    expect(key("send_receipt", done)).toEqual({ state: "passed", current: false });
    expect(key("reply_unpaid", done)).toEqual({ state: "faded", current: false });
    expect(key("log_unpaid", done)).toEqual({ state: "faded", current: false });
  });

  it("current beat is running in running, its status after; earlier show status; later wait", () => {
    expect(key("is_paid", state({ phase: "running" }))).toEqual({ state: "running", current: true });
    expect(key("is_paid", state({ phase: "settled" }))).toEqual({ state: "passed", current: true });
    expect(key("is_paid", state({ phase: "travel" }))).toEqual({ state: "passed", current: true });
    expect(key("order_webhook", state({ phase: "running" }))).toEqual({ state: "passed", current: false });
    expect(key("send_receipt", state({ phase: "settled" }))).toEqual({ state: "waiting", current: false });
  });

  it("not_reached nodes wait until their fade beat settles", () => {
    expect(key("reply_unpaid", state({ beat: 0, phase: "travel" })).state).toBe("waiting");
    expect(key("reply_unpaid", state({ beat: 1, phase: "running" })).state).toBe("waiting");
    expect(key("reply_unpaid", state({ beat: 1, phase: "settled" })).state).toBe("faded");
    expect(key("log_unpaid", state({ beat: 2, phase: "running" })).state).toBe("faded");
  });

  it("failed and stopped steps show their status", () => {
    const base = caseOf(0);
    const failing: TestCaseResult = {
      ...base,
      passed: false,
      steps: base.steps.map((step) =>
        step.nodeKey === "is_paid"
          ? { ...step, status: "failed", problems: [{ rule: "S1", severity: "error", text: "x" }] }
          : step.nodeKey === "send_receipt"
            ? { ...step, status: "stopped" }
            : step,
      ),
    };
    const t = buildReplayTimeline(replayIfFlow, failing);
    const done = state({ beat: 2, phase: "done", playing: false });
    expect(nodeVisual(t, done, "is_paid").state).toBe("failed");
    expect(nodeVisual(t, done, "send_receipt").state).toBe("stopped");
  });

  it("the selected node is current instead of the beat's node", () => {
    const selected = state({ phase: "settled", playing: false, selectedKey: "reply_unpaid" });
    expect(key("reply_unpaid", selected).current).toBe(true);
    expect(key("is_paid", selected).current).toBe(false);
    expect(key("order_webhook", state({ beat: 2, phase: "done", selectedKey: "order_webhook" })).current).toBe(true);
  });

  it("a node without a step is neutral", () => {
    expect(key("unknown", state()).state).toBe("neutral");
  });
});

describe("edgeVisual", () => {
  const taken = "is_paid:0->send_receipt:0";
  const dimmed = "is_paid:1->reply_unpaid:0";
  const faded = "reply_unpaid:0->log_unpaid:0";
  const edge = (id: string, s: ReplayState) => edgeVisual(timeline, s, id);

  it("taken edges wait, pulse only in their beat's travel, then stay taken", () => {
    expect(edge(taken, state({ beat: 0, phase: "travel" }))).toBe("waiting");
    expect(edge(taken, state({ beat: 1, phase: "running" }))).toBe("waiting");
    expect(edge(taken, state({ beat: 1, phase: "settled" }))).toBe("waiting");
    expect(edge(taken, state({ beat: 1, phase: "travel" }))).toBe("pulse");
    expect(edge(taken, state({ beat: 2, phase: "running" }))).toBe("taken");
    expect(edge(taken, state({ beat: 2, phase: "done" }))).toBe("taken");
  });

  it("dimmed edges dim from their beat's result on", () => {
    expect(edge(dimmed, state({ beat: 1, phase: "running" }))).toBe("waiting");
    expect(edge(dimmed, state({ beat: 1, phase: "settled" }))).toBe("dimmed");
    expect(edge(faded, state({ beat: 1, phase: "settled" }))).toBe("dimmed");
    expect(edge(faded, state({ beat: 0, phase: "travel" }))).toBe("waiting");
    expect(edge(dimmed, state({ beat: 2, phase: "done" }))).toBe("dimmed");
  });

  it("an edge the timeline does not know is neutral", () => {
    expect(edge("nope", state())).toBe("neutral");
  });

  it("edges dimmed at the end dim only when done", () => {
    const t: ReplayTimeline = { ...timeline, edgeDimmedAt: new Map([["late", "end"]]) };
    expect(edgeVisual(t, state({ beat: 2, phase: "settled" }), "late")).toBe("waiting");
    expect(edgeVisual(t, state({ beat: 2, phase: "done" }), "late")).toBe("dimmed");
  });
});
