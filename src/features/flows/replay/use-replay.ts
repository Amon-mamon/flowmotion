"use client";

import { useCallback, useEffect, useState } from "react";

import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

import {
  initialReplayState,
  phaseDuration,
  replayReducer,
  type ReplayAction,
  type ReplayState,
} from "./machine";
import type { ReplayTimeline } from "./timeline";

type Holder = { timeline: ReplayTimeline; reducedMotion: boolean; state: ReplayState };

export type UseReplay = {
  state: ReplayState;
  dispatch: (action: ReplayAction) => void;
  reducedMotion: boolean;
};

/**
 * Drives the replay state machine with timers (contract section 11 "Phase 4b"
 * R5). One `setTimeout` while playing, cleared on pause, phase change, and
 * unmount; pauses when the page is hidden (no auto-resume); no timer at all
 * under reduced motion. A new `timeline` resets the state with `autoplay`.
 */
export function useReplay(timeline: ReplayTimeline, options: { autoplay: boolean }): UseReplay {
  const reducedMotion = usePrefersReducedMotion();
  const [holder, setHolder] = useState<Holder>(() => ({
    timeline,
    reducedMotion,
    state: initialReplayState(timeline, { autoplay: options.autoplay, reducedMotion }),
  }));

  // Adjust state during render when the inputs change (no effect round trip).
  let current = holder;
  if (holder.timeline !== timeline) {
    current = {
      timeline,
      reducedMotion,
      state: initialReplayState(timeline, { autoplay: options.autoplay, reducedMotion, speed: holder.state.speed }),
    };
    setHolder(current);
  } else if (holder.reducedMotion !== reducedMotion) {
    current = {
      ...holder,
      reducedMotion,
      state: replayReducer(holder.state, { type: "motion", reducedMotion }, holder.timeline),
    };
    setHolder(current);
  }

  const dispatch = useCallback((action: ReplayAction) => {
    setHolder((prev) => {
      const next = replayReducer(prev.state, action, prev.timeline);
      return next === prev.state ? prev : { ...prev, state: next };
    });
  }, []);

  const { playing, phase, beat, speed } = current.state;
  const stateReduced = current.state.reducedMotion;

  useEffect(() => {
    if (!playing || stateReduced) return;
    const duration = phaseDuration(phase, speed);
    if (duration === null) return;
    const id = setTimeout(() => dispatch({ type: "tick" }), duration);
    return () => clearTimeout(id);
  }, [playing, phase, beat, speed, stateReduced, dispatch]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") dispatch({ type: "hidden" });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [dispatch]);

  return { state: current.state, dispatch, reducedMotion };
}
