import { TUNING } from "@/features/marketing/three/tuning";

/**
 * Hero graph layout (design.md "Landing 3D redesign" item 3), as plain
 * numbers so the 3D scene, the static SVG fallback, and the unit tests share
 * one source. No 3D import.
 *
 * Five nodes left to right like an n8n flow: trigger -> step -> branch to two
 * steps -> final step. Edges 1->2, 2->3, 2->4, 3->5, 4->5 (zero-based below).
 */

export type Vec3 = readonly [number, number, number];

export const GRAPH_NODES: readonly { id: string; position: Vec3; kind: "trigger" | "step" }[] = [
  { id: "trigger", position: [-3.4, 0, 0], kind: "trigger" },
  { id: "step", position: [-1.3, 0, 0.1], kind: "step" },
  { id: "branch-a", position: [0.9, 1.0, -0.15], kind: "step" },
  { id: "branch-b", position: [0.9, -1.0, 0.15], kind: "step" },
  { id: "final", position: [3.1, 0, 0], kind: "step" },
];

export const GRAPH_EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [1, 3],
  [2, 4],
  [3, 4],
];

/** Four control points of a cubic Bézier. */
export type Cubic = readonly [Vec3, Vec3, Vec3, Vec3];

/**
 * The edge curve: leaves the source node's right side and enters the target
 * node's left side, with horizontal tangents (like an n8n edge).
 */
export function edgeCurve(edgeIndex: number, nodeSize: number = TUNING.shapes.nodeSize): Cubic {
  const [from, to] = GRAPH_EDGES[edgeIndex]!;
  const a = GRAPH_NODES[from]!.position;
  const b = GRAPH_NODES[to]!.position;
  const half = nodeSize / 2;
  const start: Vec3 = [a[0] + half, a[1], a[2]];
  const end: Vec3 = [b[0] - half, b[1], b[2]];
  const k = (end[0] - start[0]) * 0.5;
  return [start, [start[0] + k, start[1], start[2]], [end[0] - k, end[1], end[2]], end];
}

/** Point on a cubic Bézier at t in 0..1. */
export function cubicPoint(c: Cubic, t: number): Vec3 {
  const u = 1 - t;
  const w0 = u * u * u;
  const w1 = 3 * u * u * t;
  const w2 = 3 * u * t * t;
  const w3 = t * t * t;
  const axis = (i: 0 | 1 | 2) => w0 * c[0][i] + w1 * c[1][i] + w2 * c[2][i] + w3 * c[3][i];
  return [axis(0), axis(1), axis(2)];
}

export type PulseTiming = {
  secondsPerEdge: number;
  staggerSeconds: number;
  restSeconds: number;
  perEdge: number;
  fade: number;
};

/**
 * State of one pulse at time `t` (seconds): `progress` along its edge (0..1)
 * and `strength` (0..1; 0 = hidden, used for the fade in and out). Each pulse
 * crosses its edge in `secondsPerEdge`, then rests for `restSeconds`; edges
 * are staggered by `staggerSeconds`, pulses on one edge spread evenly.
 */
export function pulseState(
  edgeIndex: number,
  pulseIndex: number,
  t: number,
  timing: PulseTiming = TUNING.pulses,
): { progress: number; strength: number } {
  const cycle = timing.secondsPerEdge + timing.restSeconds;
  const offset = edgeIndex * timing.staggerSeconds + (pulseIndex * cycle) / Math.max(1, timing.perEdge);
  const local = (((t - offset) % cycle) + cycle) % cycle;
  if (local >= timing.secondsPerEdge) return { progress: 1, strength: 0 };
  const progress = local / timing.secondsPerEdge;
  const fade = Math.max(1e-6, timing.fade);
  const strength = Math.min(1, progress / fade, (1 - progress) / fade);
  return { progress, strength: Math.max(0, strength) };
}

/** Mouse parallax target: pointer in -1..1 to a tilt in radians (clamped). */
export function tiltTarget(pointer: { x: number; y: number }, maxDegrees: number = TUNING.motion.tiltDegrees) {
  const clamp = (v: number) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
  const max = (maxDegrees * Math.PI) / 180;
  // Pointer right turns the graph toward it (rotate y +); pointer down tips it (rotate x +).
  return { x: clamp(pointer.y) * max, y: clamp(pointer.x) * max };
}

/** Frame-rate independent exponential damping toward `target`. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * Math.max(0, dt));
}

/** Slow vertical float of the whole group at time t. */
export function floatOffset(t: number, amplitude: number = TUNING.motion.floatAmplitude, period: number = TUNING.motion.floatPeriod) {
  return amplitude * Math.sin((2 * Math.PI * t) / period);
}
