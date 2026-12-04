import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { replayIfFlow, replayIfRun } from "@/features/flows/fixtures";
import type { TestCaseResult } from "@/schemas/test-run";

import { phaseDuration, type ReplayPhase, type ReplaySpeed } from "./machine";
import { buildReplayTimeline } from "./timeline";
import { useReplay } from "./use-replay";

const caseOf = (index: number): TestCaseResult => {
  const testCase = replayIfRun.cases[index];
  if (testCase === undefined) throw new Error("missing case");
  return testCase;
};

/** 3 beats: two with a taken edge, then the last. */
const timeline = buildReplayTimeline(replayIfFlow, caseOf(0));
/** running, settled, travel ×2 then running, settled. */
const PHASES: ReplayPhase[] = ["running", "settled", "travel", "running", "settled", "travel", "running", "settled"];

let reduced = false;
const mediaListeners = new Set<() => void>();

function installMatchMedia() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      get matches() {
        return query.includes("prefers-reduced-motion") ? reduced : false;
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: () => void) => mediaListeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => mediaListeners.delete(listener),
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  );
}

let visibility: DocumentVisibilityState = "visible";

beforeEach(() => {
  reduced = false;
  visibility = "visible";
  mediaListeners.clear();
  installMatchMedia();
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const advance = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

function totalMs(speed: ReplaySpeed) {
  return PHASES.reduce((sum, phase) => sum + (phaseDuration(phase, speed) ?? 0), 0);
}

describe("useReplay", () => {
  it.each([1, 2] as const)("a 3-beat autoplay reaches done after exactly the summed durations at %ix", (speed) => {
    const { result } = renderHook(() => useReplay(timeline, { autoplay: true }));
    if (speed === 2) act(() => result.current.dispatch({ type: "speed", speed: 2 }));
    expect(totalMs(speed)).toBe(speed === 1 ? 4000 : 2000);

    let elapsed = 0;
    for (const phase of PHASES) {
      // Each phase holds for exactly its duration, then the next one starts.
      expect(result.current.state.phase).toBe(phase);
      const duration = phaseDuration(phase, speed) ?? 0;
      advance(duration - 1);
      expect(result.current.state.phase).toBe(phase);
      advance(1);
      elapsed += duration;
    }
    expect(elapsed).toBe(totalMs(speed));

    expect(result.current.state).toMatchObject({ beat: 2, phase: "done", playing: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("visibilitychange to hidden pauses and leaves no timer pending; no auto-resume", () => {
    const { result } = renderHook(() => useReplay(timeline, { autoplay: true }));
    expect(vi.getTimerCount()).toBe(1);
    advance(700);
    expect(result.current.state).toMatchObject({ beat: 0, phase: "settled", playing: true });

    visibility = "hidden";
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.state).toMatchObject({ beat: 0, phase: "settled", playing: false });
    expect(vi.getTimerCount()).toBe(0);

    visibility = "visible";
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    advance(5000);
    expect(result.current.state).toMatchObject({ beat: 0, phase: "settled", playing: false });
  });

  it("pause clears the timer and play resumes the current phase", () => {
    const { result } = renderHook(() => useReplay(timeline, { autoplay: true }));
    act(() => result.current.dispatch({ type: "pause" }));
    expect(vi.getTimerCount()).toBe(0);
    act(() => result.current.dispatch({ type: "play" }));
    expect(vi.getTimerCount()).toBe(1);
    advance(600);
    expect(result.current.state.phase).toBe("settled");
  });

  it("unmount leaves no timer", () => {
    const { unmount } = renderHook(() => useReplay(timeline, { autoplay: true }));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("without autoplay it shows the final state and sets no timer", () => {
    const { result } = renderHook(() => useReplay(timeline, { autoplay: false }));
    expect(result.current.state).toMatchObject({ beat: 2, phase: "done", playing: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("under reduced motion no timer is ever set", () => {
    reduced = true;
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const { result } = renderHook(() => useReplay(timeline, { autoplay: true }));
    expect(result.current.reducedMotion).toBe(true);
    expect(result.current.state).toMatchObject({ phase: "done", playing: false, reducedMotion: true });

    act(() => result.current.dispatch({ type: "play" }));
    act(() => result.current.dispatch({ type: "restart" }));
    expect(result.current.state).toMatchObject({ beat: 0, phase: "settled", playing: false });
    act(() => result.current.dispatch({ type: "next" }));
    act(() => result.current.dispatch({ type: "speed", speed: 2 }));
    advance(10_000);

    expect(result.current.state).toMatchObject({ beat: 1, phase: "settled", playing: false });
    expect(vi.getTimerCount()).toBe(0);
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it("turning reduced motion on while playing pauses and clears the timer", () => {
    const { result } = renderHook(() => useReplay(timeline, { autoplay: true }));
    expect(vi.getTimerCount()).toBe(1);
    reduced = true;
    act(() => {
      for (const listener of mediaListeners) listener();
    });
    expect(result.current.state).toMatchObject({ phase: "settled", playing: false, reducedMotion: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a new timeline resets the state with the current autoplay option", () => {
    const other = buildReplayTimeline(replayIfFlow, caseOf(1));
    const { result, rerender } = renderHook(({ t, autoplay }) => useReplay(t, { autoplay }), {
      initialProps: { t: timeline, autoplay: false },
    });
    expect(result.current.state.phase).toBe("done");
    rerender({ t: other, autoplay: true });
    expect(result.current.state).toMatchObject({ beat: 0, phase: "running", playing: true });
    rerender({ t: timeline, autoplay: false });
    expect(result.current.state).toMatchObject({ beat: 2, phase: "done", playing: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
