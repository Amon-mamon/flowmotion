import { cancelFrame, frame, type FrameData } from "motion/react";

/**
 * The one endless loop on the landing page: the data dots (design.md
 * "Landing motion identity" item 3 and "Pausing"). It schedules frames only
 * while the tab is visible and while `onFrame` reports something to draw;
 * `start()` resumes it (on scroll, resize, or the tab becoming visible).
 *
 * It runs in the `render` step of Motion's frame loop, not its own
 * requestAnimationFrame: the dots then read the scroll and line values Motion
 * (and Lenis, which is stepped in the same loop) computed in this very frame,
 * so they never trail the line by a frame while scrolling.
 */
export type DotLoop = { start: () => void; stop: () => void; destroy: () => void };

export function createDotLoop(onFrame: (dtSeconds: number) => boolean): DotLoop {
  let scheduled = false;
  let last: number | null = null;
  const hidden = () => document.visibilityState === "hidden";

  const tick = ({ timestamp }: FrameData) => {
    scheduled = false;
    // Cap the step so a long pause never makes the dots jump far ahead.
    const dt = last === null ? 0 : Math.min((timestamp - last) / 1000, 0.1);
    last = timestamp;
    const keepGoing = onFrame(dt);
    if (keepGoing && !hidden()) {
      scheduled = true;
      frame.render(tick);
    } else {
      last = null;
    }
  };

  const start = () => {
    if (scheduled || hidden()) return;
    scheduled = true;
    frame.render(tick);
  };

  const stop = () => {
    cancelFrame(tick);
    scheduled = false;
    last = null;
  };

  const onVisibility = () => {
    if (hidden()) stop();
    else start();
  };
  document.addEventListener("visibilitychange", onVisibility);

  return {
    start,
    stop,
    destroy: () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
