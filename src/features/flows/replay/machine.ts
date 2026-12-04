import type { ReplayMoment, ReplayTimeline } from "./timeline";

/**
 * Replay state machine (contract section 11 "Phase 4b" R4). Pure: the hook
 * (`use-replay.ts`) owns the timers and feeds `tick` actions in.
 */

export type ReplayPhase = "running" | "settled" | "travel" | "done";
export type ReplaySpeed = 1 | 2;

export type ReplayState = {
  beat: number;
  phase: ReplayPhase;
  playing: boolean;
  speed: ReplaySpeed;
  selectedKey: string | null;
  reducedMotion: boolean;
};

export type ReplayAction =
  | { type: "tick" }
  | { type: "play" }
  | { type: "pause" }
  | { type: "hidden" }
  | { type: "next" }
  | { type: "restart" }
  | { type: "speed"; speed: ReplaySpeed }
  | { type: "select"; nodeKey: string }
  | { type: "case" }
  /** The reduced-motion preference changed while mounted (R5 "and on change"). */
  | { type: "motion"; reducedMotion: boolean };

export type NodeRunState = "neutral" | "waiting" | "running" | "passed" | "failed" | "stopped" | "faded";
export type NodeReplayVisual = { state: NodeRunState; current: boolean };
export type EdgeVisual = "neutral" | "waiting" | "pulse" | "taken" | "dimmed";

const DURATIONS_1X: Readonly<Record<Exclude<ReplayPhase, "done">, number>> = {
  running: 600,
  settled: 400,
  travel: 500,
};

/** Milliseconds a phase lasts; `null` for `done` (no timer). */
export function phaseDuration(phase: ReplayPhase, speed: ReplaySpeed): number | null {
  if (phase === "done") return null;
  return DURATIONS_1X[phase] / speed;
}

export function initialReplayState(
  timeline: ReplayTimeline,
  options: { autoplay: boolean; reducedMotion: boolean; speed?: ReplaySpeed },
): ReplayState {
  const start = options.autoplay && !options.reducedMotion && timeline.beats.length > 0;
  return {
    beat: start ? 0 : Math.max(0, timeline.beats.length - 1),
    phase: start ? "running" : "done",
    playing: start,
    speed: options.speed ?? 1,
    selectedKey: null,
    reducedMotion: options.reducedMotion,
  };
}

const isLast = (timeline: ReplayTimeline, beat: number) => beat >= timeline.beats.length - 1;

const finished = (state: ReplayState): ReplayState => ({ ...state, phase: "done", playing: false });

export function replayReducer(state: ReplayState, action: ReplayAction, timeline: ReplayTimeline): ReplayState {
  const empty = timeline.beats.length === 0;
  switch (action.type) {
    case "tick": {
      if (!state.playing || state.phase === "done" || state.reducedMotion) return state;
      if (state.phase === "running") return { ...state, phase: "settled" };
      if (state.phase === "settled") {
        if (isLast(timeline, state.beat)) return finished(state);
        const hasTaken = (timeline.beats[state.beat]?.takenEdgeIds.length ?? 0) > 0;
        if (hasTaken) return { ...state, phase: "travel" };
        return { ...state, beat: state.beat + 1, phase: "running" };
      }
      return { ...state, beat: state.beat + 1, phase: "running" };
    }
    case "play": {
      if (state.reducedMotion) return state;
      if (state.phase === "done") {
        if (empty) return state;
        return { ...state, beat: 0, phase: "running", playing: true, selectedKey: null };
      }
      return { ...state, playing: true, selectedKey: null };
    }
    case "pause":
    case "hidden":
      return state.playing ? { ...state, playing: false } : state;
    case "next": {
      if (state.phase === "done") return state;
      const paused = { ...state, playing: false, selectedKey: null };
      if (state.phase === "running") return { ...paused, phase: "settled" };
      if (isLast(timeline, state.beat)) return finished(paused);
      return { ...paused, beat: state.beat + 1, phase: "settled" };
    }
    case "restart": {
      if (empty) return { ...finished(state), beat: 0, selectedKey: null };
      if (state.reducedMotion) return { ...state, beat: 0, phase: "settled", playing: false, selectedKey: null };
      return { ...state, beat: 0, phase: "running", playing: true, selectedKey: null };
    }
    case "speed":
      return { ...state, speed: action.speed };
    case "select":
      return { ...state, playing: false, selectedKey: action.nodeKey };
    case "case":
      return initialReplayState(timeline, { autoplay: false, reducedMotion: state.reducedMotion, speed: state.speed });
    case "motion": {
      if (action.reducedMotion === state.reducedMotion) return state;
      if (!action.reducedMotion) return { ...state, reducedMotion: false };
      const phase = state.phase === "running" || state.phase === "travel" ? "settled" : state.phase;
      return { ...state, reducedMotion: true, playing: false, phase };
    }
  }
}

/** True once `moment` is visible: an earlier beat, the current beat after `running`, or the end. */
function momentShown(moment: ReplayMoment | undefined, state: ReplayState): boolean {
  if (moment === undefined) return false;
  if (state.phase === "done") return true;
  if (moment === "end") return false;
  return moment < state.beat || (moment === state.beat && state.phase !== "running");
}

export function nodeVisual(timeline: ReplayTimeline, state: ReplayState, nodeKey: string): NodeReplayVisual {
  const currentBeatKey = state.phase === "done" ? null : (timeline.beats[state.beat]?.nodeKey ?? null);
  const current = state.selectedKey !== null ? state.selectedKey === nodeKey : currentBeatKey === nodeKey;
  const step = timeline.stepOf.get(nodeKey);
  if (step === undefined) return { state: "neutral", current };
  if (step.status === "not_reached") {
    return { state: momentShown(timeline.nodeFadesAt.get(nodeKey), state) ? "faded" : "waiting", current };
  }
  const beat = timeline.beatOf.get(nodeKey);
  if (beat === undefined) return { state: "neutral", current };
  if (state.phase === "done" || beat < state.beat) return { state: step.status, current };
  if (beat === state.beat) return { state: state.phase === "running" ? "running" : step.status, current };
  return { state: "waiting", current };
}

export function edgeVisual(timeline: ReplayTimeline, state: ReplayState, edgeId: string): EdgeVisual {
  const takenAt = timeline.edgeTakenAt.get(edgeId);
  if (takenAt !== undefined) {
    if (state.phase === "done" || takenAt < state.beat) return "taken";
    if (takenAt === state.beat && state.phase === "travel") return state.reducedMotion ? "taken" : "pulse";
    return "waiting";
  }
  const dimmedAt = timeline.edgeDimmedAt.get(edgeId);
  if (dimmedAt === undefined) return "neutral";
  return momentShown(dimmedAt, state) ? "dimmed" : "waiting";
}
