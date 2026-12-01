import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HeroSceneProps } from "@/features/marketing/three/gate";

/**
 * Landing 3D redesign L2 tests (contract section 11, L2 item 3 a-f). The
 * scene module is never loaded here: `loadHeroScene` is replaced by a spy
 * that resolves to a mock scene, so no WebGL is needed.
 */

const scene = vi.hoisted(() => ({ props: null as HeroSceneProps | null, mounts: 0 }));

function MockScene(props: HeroSceneProps) {
  useEffect(() => {
    scene.props = props;
  });
  useEffect(() => {
    scene.mounts += 1;
    props.onReady();
    // Run once on mount, like the real first frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <canvas data-mock-scene="" />;
}

const loader = vi.hoisted(() => ({ fn: null as null | ReturnType<typeof vi.fn> }));

vi.mock("@/features/marketing/three/gate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/marketing/three/gate")>();
  loader.fn = vi.fn(async () => ({ HeroScene: MockScene }));
  return { ...actual, loadHeroScene: loader.fn };
});

import { HERO } from "@/features/marketing/copy";
import { Hero } from "@/features/marketing/components/hero";
import { LandingPage } from "@/features/marketing/components/landing-page";
import { SiteFooter } from "@/features/marketing/components/site-footer";
import { SiteHeader } from "@/features/marketing/components/site-header";
import { createEdgeGeometry, createFaceSquareGeometry, createNodeGeometry, createOutlineGeometry, createPulseGeometry, triangleCount } from "@/features/marketing/three/geometry";
import { resetWebGLCache } from "@/features/marketing/three/gate";
import {
  cubicPoint,
  damp,
  edgeCurve,
  floatOffset,
  GRAPH_EDGES,
  GRAPH_NODES,
  pulseState,
  tiltTarget,
} from "@/features/marketing/three/layout";
import { PALETTE, PALETTE_TOKENS } from "@/features/marketing/three/palette";
import { TUNING } from "@/features/marketing/three/tuning";
import { installMatchMedia } from "@/features/marketing/test-media";

class AlwaysInView {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    queueMicrotask(() =>
      this.callback(
        [{ target, isIntersecting: true, intersectionRatio: 1 } as unknown as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      ),
    );
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

function stubWebGL(available: boolean) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => (available ? {} : null)) as never);
}

const wait = (ms: number) => act(async () => new Promise<void>((resolve) => setTimeout(resolve, ms)));

beforeEach(() => {
  resetWebGLCache();
  loader.fn!.mockClear();
  scene.props = null;
  scene.mounts = 0;
  vi.stubGlobal("IntersectionObserver", AlwaysInView);
  vi.stubGlobal("EventTarget", Object.getPrototypeOf(Node.prototype).constructor);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("L2 a: 3D gate", () => {
  const cases = [
    { name: "reduced motion", media: { reduced: true, desktop: true, finePointer: true }, webgl: true },
    { name: "below 768 px", media: { reduced: false, desktop: false, finePointer: true }, webgl: true },
    { name: "no WebGL", media: { reduced: false, desktop: true, finePointer: true }, webgl: false },
  ];
  for (const c of cases) {
    it(`${c.name}: static fallback only, the scene module is never loaded`, async () => {
      installMatchMedia(c.media);
      stubWebGL(c.webgl);
      render(<Hero />);
      await wait(400);
      expect(document.querySelector("[data-hero-fallback]")).not.toBeNull();
      expect(document.querySelector("[data-hero-scene]")).toBeNull();
      expect(document.querySelector("canvas")).toBeNull();
      expect(loader.fn).not.toHaveBeenCalled();
    });
  }

  it("all gates pass: loads the scene once, then the fallback is replaced", async () => {
    installMatchMedia({ reduced: false, desktop: true, finePointer: true });
    stubWebGL(true);
    render(<Hero />);
    // Server-equivalent first paint: the fallback is there before the idle load.
    expect(document.querySelector("[data-hero-fallback]")).not.toBeNull();
    await waitFor(() => expect(document.querySelector("[data-mock-scene]")).not.toBeNull());
    expect(loader.fn).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.querySelector("[data-hero-fallback]")).toBeNull(), { timeout: 2000 });
    expect(document.querySelector("[data-hero-scene]")!.className).toContain("opacity-100");
    expect(scene.props!.running).toBe(true);
    expect(loader.fn).toHaveBeenCalledTimes(1);
  });

  it("turning reduced motion on while open unmounts the scene and restores the fallback", async () => {
    installMatchMedia({ reduced: false, desktop: true, finePointer: true });
    stubWebGL(true);
    render(<Hero />);
    await waitFor(() => expect(document.querySelector("[data-mock-scene]")).not.toBeNull());
    const { setMedia } = await import("@/features/marketing/test-media");
    act(() => setMedia({ reduced: true }));
    expect(document.querySelector("[data-mock-scene]")).toBeNull();
    expect(document.querySelector("[data-hero-fallback]")).not.toBeNull();
  });
});

describe("L2 b: context loss", () => {
  it("restores the static fallback and unmounts the canvas", async () => {
    installMatchMedia({ reduced: false, desktop: true, finePointer: true });
    stubWebGL(true);
    render(<Hero />);
    await waitFor(() => expect(document.querySelector("[data-mock-scene]")).not.toBeNull());
    await waitFor(() => expect(document.querySelector("[data-hero-fallback]")).toBeNull(), { timeout: 2000 });
    act(() => scene.props!.onFallback());
    expect(document.querySelector("[data-mock-scene]")).toBeNull();
    expect(document.querySelector("[data-hero-fallback]")).not.toBeNull();
  });
});

describe("L2 c: server render", () => {
  it("has the hero text and buttons, the static graph, and no canvas", () => {
    const html = renderToString(<LandingPage />);
    expect(html).toContain(HERO.heading);
    expect(html).toContain(HERO.lead);
    expect(html).toContain(HERO.primary.label);
    expect(html).toContain(HERO.secondary.label);
    expect(html).toContain("data-hero-fallback");
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("data-hero-scene=");
  });

  it("the hero renders its text and CTA as real HTML in the client too", () => {
    installMatchMedia({ reduced: true });
    render(<Hero />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(HERO.heading);
    expect(screen.getByText(HERO.lead)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: HERO.primary.label })).toHaveAttribute("href", "/signup");
    expect(screen.getByRole("link", { name: HERO.secondary.label })).toHaveAttribute("href", "#how-it-works");
  });
});

describe("L2 d: decorative scene wrapper", () => {
  it("is aria-hidden, takes no pointer events, and holds nothing focusable", async () => {
    installMatchMedia({ reduced: false, desktop: true, finePointer: true });
    stubWebGL(true);
    render(<Hero />);
    await waitFor(() => expect(document.querySelector("[data-hero-scene]")).not.toBeNull());
    for (const root of document.querySelectorAll("[data-hero-scene], [data-hero-fallback]")) {
      expect(root.getAttribute("aria-hidden")).toBe("true");
      expect(root.getAttribute("class") ?? "").toContain("pointer-events-none");
      expect(root.querySelectorAll("a, button, input, select, textarea, [tabindex]")).toHaveLength(0);
    }
    // The flow line's handle is the scene box.
    const box = document.querySelector("[data-flow-handle]")!;
    expect(box.contains(document.querySelector("[data-hero-scene]"))).toBe(true);
  });
});

describe("L2 e: palette", () => {
  it("equals the --fm-* tokens in globals.css", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    for (const [key, token] of Object.entries(PALETTE_TOKENS)) {
      const match = css.match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
      expect(match, token).not.toBeNull();
      expect(PALETTE[key as keyof typeof PALETTE].toLowerCase(), token).toBe(match![1]!.toLowerCase());
    }
  });

  it("tuning colours are palette entries only (or the white key light)", () => {
    const allowed = new Set<string>([...Object.values(PALETTE), "#ffffff"]);
    for (const [role, value] of Object.entries(TUNING.colors)) expect(allowed.has(value), role).toBe(true);
  });
});

describe("L2 f: layout helpers (no WebGL)", () => {
  it("five nodes, one coral trigger first, edges 1-2, 2-3, 2-4, 3-5, 4-5", () => {
    expect(GRAPH_NODES).toHaveLength(5);
    expect(GRAPH_NODES.map((n) => n.kind)).toEqual(["trigger", "step", "step", "step", "step"]);
    expect(GRAPH_EDGES).toEqual([
      [0, 1],
      [1, 2],
      [1, 3],
      [2, 4],
      [3, 4],
    ]);
    // Left to right.
    for (const [from, to] of GRAPH_EDGES) expect(GRAPH_NODES[to]!.position[0]).toBeGreaterThan(GRAPH_NODES[from]!.position[0]);
  });

  it("edges leave the right side and enter the left side with horizontal tangents", () => {
    GRAPH_EDGES.forEach(([from, to], i) => {
      const c = edgeCurve(i, 1);
      expect(c[0][0]).toBeCloseTo(GRAPH_NODES[from]!.position[0] + 0.5);
      expect(c[3][0]).toBeCloseTo(GRAPH_NODES[to]!.position[0] - 0.5);
      expect(c[1][1]).toBe(c[0][1]);
      expect(c[2][1]).toBe(c[3][1]);
      expect(cubicPoint(c, 0)).toEqual(c[0]);
      const end = cubicPoint(c, 1);
      for (const k of [0, 1, 2] as const) expect(end[k]).toBeCloseTo(c[3][k]);
    });
  });

  it("pulses cross in 1.6 s, staggered 0.3 s, fading over the first and last 10%", () => {
    const timing = { secondsPerEdge: 1.6, staggerSeconds: 0.3, restSeconds: 0.9, perEdge: 1, fade: 0.1 };
    expect(pulseState(0, 0, 0, timing)).toEqual({ progress: 0, strength: 0 });
    expect(pulseState(0, 0, 0.8, timing).progress).toBeCloseTo(0.5);
    expect(pulseState(0, 0, 0.8, timing).strength).toBe(1);
    expect(pulseState(0, 0, 0.08, timing).strength).toBeCloseTo(0.5);
    expect(pulseState(0, 0, 1.52, timing).strength).toBeCloseTo(0.5);
    // Resting after the crossing: hidden.
    expect(pulseState(0, 0, 2.0, timing).strength).toBe(0);
    // Edge 1 runs 0.3 s behind edge 0, and the cycle repeats.
    expect(pulseState(1, 0, 1.1, timing).progress).toBeCloseTo(pulseState(0, 0, 0.8, timing).progress);
    expect(pulseState(0, 0, 0.8 + 2.5, timing).progress).toBeCloseTo(0.5);
    for (let t = 0; t < 10; t += 0.07) {
      const s = pulseState(3, 0, t, timing);
      expect(s.strength).toBeGreaterThanOrEqual(0);
      expect(s.strength).toBeLessThanOrEqual(1);
      expect(s.progress).toBeGreaterThanOrEqual(0);
      expect(s.progress).toBeLessThanOrEqual(1);
    }
  });

  it("tilt is at most the tuned degrees per axis, damped, and the float is gentle", () => {
    const max = (4 * Math.PI) / 180;
    expect(tiltTarget({ x: 5, y: -5 }, 4)).toEqual({ x: -max, y: max });
    expect(tiltTarget({ x: Number.NaN, y: 0 }, 4)).toEqual({ x: 0, y: 0 });
    // Settles in about 0.5 s at the default damping.
    let v = 0;
    for (let i = 0; i < 30; i += 1) v = damp(v, 1, TUNING.motion.tiltDamping, 1 / 60);
    expect(v).toBeGreaterThan(0.95);
    expect(damp(0.5, 1, 8, 0)).toBe(0.5);
    for (let t = 0; t < 12; t += 0.5) expect(Math.abs(floatOffset(t, 0.04, 6))).toBeLessThanOrEqual(0.04 + 1e-9);
  });

  it("the whole scene stays under 15,000 triangles", () => {
    const steps = GRAPH_NODES.length - 1;
    const total =
      triangleCount(createNodeGeometry()) * GRAPH_NODES.length +
      (triangleCount(createOutlineGeometry()) + triangleCount(createFaceSquareGeometry())) * steps +
      GRAPH_EDGES.reduce((sum, _, i) => sum + triangleCount(createEdgeGeometry(i)), 0) +
      triangleCount(createPulseGeometry()) * GRAPH_EDGES.length * TUNING.pulses.perEdge;
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(15_000);
  });
});

describe("Marketing wordmark uses FlowMark (D-86)", () => {
  it("header and footer links are named Flow Motion and show the FlowMark, not the square", () => {
    installMatchMedia({ reduced: true });
    render(
      <>
        <SiteHeader drawWordmark />
        <SiteFooter />
      </>,
    );
    for (const landmark of [screen.getByRole("banner"), screen.getByRole("contentinfo")]) {
      const link = within(landmark).getByRole("link", { name: "Flow Motion" });
      expect(link.textContent).toBe("Flow Motion");
      const mark = link.querySelector("[data-flow-mark]");
      expect(mark).not.toBeNull();
      expect(mark).toHaveAttribute("aria-hidden", "true");
      expect(link.querySelector("span.bg-primary")).toBeNull();
      expect(link.querySelector("[data-wordmark-line]")).not.toBeNull();
    }
  });
});
