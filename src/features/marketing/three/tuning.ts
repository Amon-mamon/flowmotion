import { PALETTE } from "@/features/marketing/three/palette";

/**
 * Hero 3D tuning knobs, all in one place so the owner's feedback can be
 * applied quickly (contract section 11 "Landing 3D redesign" L2, owner check).
 * Change a number, save, and the dev server hot-reloads the scene.
 *
 * Units: three.js world units (one node is about 1 x 1), seconds, degrees.
 * Colours must stay palette entries (same colours rule, D-85): pick a key of
 * PALETTE, never a new hex value. No 3D import here.
 */
export const TUNING = {
  // ---- Colours (roles -> palette entries) ----------------------------------
  colors: {
    /** Node 1, the trigger: solid coral like the FlowMark's filled node. */
    triggerNode: PALETTE.accent,
    /** Nodes 2..5: dark satin body. */
    darkNode: PALETTE.surface2,
    /** Thin outline on the front face of the dark nodes. */
    darkNodeOutline: PALETTE.border,
    /** Small square on the face of each dark node. */
    faceSquare: PALETTE.accent,
    /** Edge tubes. */
    edge: PALETTE.accent,
    /** Travelling pulses. */
    pulse: PALETTE.accent,
    /** Pulses fade from this colour (the page background) to `pulse`. */
    pulseFadeFrom: PALETTE.background,
    /** Rim and point lights. */
    rimLight: PALETTE.accent,
    keyLight: "#ffffff",
  },

  // ---- Materials ------------------------------------------------------------
  materials: {
    darkRoughness: 0.45,
    darkMetalness: 0.2,
    triggerRoughness: 0.35,
    triggerMetalness: 0.1,
    /** How much the coral node glows by itself (0 = none). */
    triggerEmissive: 0.35,
    /** Edge tube opacity over the background (design: coral overlay at 60%). */
    edgeOpacity: 0.6,
    /** Opacity of the outline ring on dark nodes. */
    outlineOpacity: 1,
  },

  // ---- Lights (no shadows, no environment map) ------------------------------
  lights: {
    ambient: 0.35,
    /** Soft key light from the upper left front. */
    key: 1.3,
    keyPosition: [-4, 5, 6] as const,
    /** Coral rim light from behind, catches the rounded edges (0 = off). */
    rim: 1.6,
    rimPosition: [3, 2.5, -6] as const,
    /** Weak coral point light near node 1. */
    coralPoint: 4,
    coralPointDistance: 3.5,
    coralPointOffset: [0, 0.2, 1.2] as const,
  },

  // ---- Shapes ---------------------------------------------------------------
  shapes: {
    nodeSize: 1.0,
    nodeDepth: 0.28,
    nodeRadius: 0.18,
    /** Smoothness of the rounded corners (more = more triangles). */
    nodeSegments: 4,
    faceSquareSize: 0.26,
    outlineWidth: 0.035,
    edgeRadius: 0.02,
    edgeSegments: 64,
    edgeRadialSegments: 8,
    pulseRadius: 0.055,
  },

  // ---- Pulses ---------------------------------------------------------------
  pulses: {
    /** Seconds for one pulse to cross one edge. */
    secondsPerEdge: 1.6,
    /** Delay between the pulses of neighbouring edges. */
    staggerSeconds: 0.3,
    /** Quiet time after each crossing before the next one starts. */
    restSeconds: 0.9,
    /** Pulses on each edge (spread evenly in time). */
    perEdge: 1,
    /** Fade-in and fade-out share of each crossing (0.1 = first and last 10%). */
    fade: 0.1,
  },

  // ---- Motion (calm) --------------------------------------------------------
  motion: {
    /** Slow float of the whole graph: amplitude in units, period in seconds. */
    floatAmplitude: 0.04,
    floatPeriod: 6,
    /** Mouse parallax: maximum tilt toward the pointer, degrees per axis. */
    tiltDegrees: 4,
    /** Damping of the tilt (higher = snappier; 8 settles in about 0.5 s). */
    tiltDamping: 8,
    /**
     * Extra lean (degrees) as the hero scrolls out of view. design.md says no
     * scroll-linked motion in the hero, so the default is 0 (off). Try 2 to 3
     * if the owner wants a very slight scroll response.
     */
    scrollTiltDegrees: 0,
    /** Canvas fade-in over the static fallback, milliseconds. */
    fadeInMs: 400,
  },

  // ---- Camera and framing ---------------------------------------------------
  camera: {
    position: [0, 0.6, 9.5] as const,
    fov: 38,
    /** Resting rotation of the graph, degrees (x tips it back, y turns it). */
    baseRotation: [-10, 14, 0] as const,
    /** Graph scale inside the box. */
    scale: 1,
  },
} as const;
