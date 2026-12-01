/**
 * 3D gate helpers (design.md "Landing 3D redesign" item 9). No 3D import:
 * the hero imports this file statically, and the scene module is reached
 * only through the dynamic `import()` in `loadHeroScene`, so Three.js lives
 * in its own lazy chunk and is never part of the server render or the
 * initial landing bundle.
 */

import type { RefObject } from "react";

/** Props of the lazily loaded hero scene (kept here so callers never import the scene module). */
export type HeroSceneProps = {
  /** Pointer offset from the hero centre, each axis -1..1 (0,0 when away). */
  pointer: RefObject<{ x: number; y: number }>;
  /** Render loop on only while the box is in view and the tab is visible. */
  running: boolean;
  /** First frame rendered: the hero fades the canvas in. */
  onReady: () => void;
  /** WebGL context lost: the hero unmounts the canvas and shows the fallback. */
  onFallback: () => void;
};

let webgl: boolean | null = null;

/** True when a detached canvas can create a WebGL context. Cached per page. */
export function hasWebGL(): boolean {
  if (webgl !== null) return webgl;
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    webgl = Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    webgl = false;
  }
  return webgl;
}

/** Test-only: forget the cached WebGL result. */
export function resetWebGLCache(): void {
  webgl = null;
}

/** Loads the hero scene chunk (three, @react-three/fiber, @react-three/drei). */
export function loadHeroScene() {
  return import("@/features/marketing/three/hero-scene");
}

/** Runs `run` when the browser is idle (200 ms timeout where unavailable); returns a cancel function. */
export function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 2000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 200);
  return () => window.clearTimeout(id);
}
