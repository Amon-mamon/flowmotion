"use client";

import { useInView } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type RefObject } from "react";

import { HERO } from "@/features/marketing/copy";
import { Magnetic } from "@/features/marketing/components/magnetic";
import {
  containerClass,
  primaryButtonClass,
  secondaryButtonClass,
  Tag,
} from "@/features/marketing/components/primitives";
import { DESKTOP_QUERY, FINE_POINTER_QUERY, useMediaQuery, useMounted } from "@/features/marketing/hooks";
import { HeroGraphFallback } from "@/features/marketing/three/fallback";
import { hasWebGL, loadHeroScene, whenIdle, type HeroSceneProps } from "@/features/marketing/three/gate";
import { TUNING } from "@/features/marketing/three/tuning";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

/**
 * Hero (design.md "Landing 3D redesign" item 3): centred copy on the
 * background grid (real HTML, the LCP), then the scene box with the living
 * flow graph. The box shows the static SVG graph on the server and first
 * paint; after mount, when the 3D gate passes (768 px and up, reduced motion
 * off, WebGL available), the 3D scene chunk is imported when the browser is
 * idle and fades in over the fallback. The box carries the flow line's
 * output handle (`data-flow-handle`).
 */
export function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const mounted = useMounted();

  return (
    <section
      ref={sectionRef}
      data-flow-hero=""
      aria-labelledby="hero-heading"
      className="relative isolate overflow-hidden"
    >
      <div
        aria-hidden="true"
        className="fm-grid-bg absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
      />
      <div className={`${containerClass} flex flex-col items-center pt-20 text-center md:pt-32`}>
        <Tag>{HERO.tag}</Tag>
        <h1
          id="hero-heading"
          tabIndex={-1}
          className="mt-6 max-w-[920px] text-[44px] leading-[48px] font-semibold tracking-[-0.04em] text-balance text-foreground outline-none md:text-[72px] md:leading-[76px]"
        >
          {HERO.heading}
        </h1>
        <p className="mt-6 max-w-[640px] text-lg leading-7 text-pretty text-muted-foreground md:text-xl md:leading-[30px]">
          {HERO.lead}
        </p>
        <div className="mt-10 flex flex-col items-stretch gap-3 self-stretch sm:flex-row sm:items-center sm:justify-center sm:self-auto">
          <Magnetic className="flex flex-col sm:inline-flex">
            <Link href={HERO.primary.href} className={primaryButtonClass}>
              {HERO.primary.label}
            </Link>
          </Magnetic>
          <a href={HERO.secondary.href} className={secondaryButtonClass}>
            {HERO.secondary.label}
          </a>
        </div>
      </div>

      <div className={`${containerClass} relative pt-6 pb-20 md:pb-32`}>
        <div
          aria-hidden="true"
          className="fm-hero-glow absolute inset-x-0 top-0 -z-10 mx-auto h-full max-w-[1100px]"
        />
        <div
          data-flow-handle=""
          data-hero-scene-box=""
          className="relative mx-auto aspect-[2/1] w-full max-w-[1200px] md:max-h-[520px]"
        >
          <HeroGraph heroRef={sectionRef} />
          {mounted ? <OutputHandle /> : null}
        </div>
      </div>
    </section>
  );
}

/** The flow line's output handle: 8 px circle on the scene box's bottom edge, centred. */
function OutputHandle() {
  return (
    <span
      aria-hidden="true"
      data-flow-output=""
      className="pointer-events-none absolute bottom-0 left-1/2 size-2 -translate-x-1/2 translate-y-1/2 rounded-full border-[1.5px] border-primary bg-background"
    />
  );
}

type HeroSceneComponent = ComponentType<HeroSceneProps>;

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

/** True while the tab is visible (false on the server). */
function usePageVisible(): boolean {
  return useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState !== "hidden",
    () => false,
  );
}

/**
 * The 3D gate (design.md item 9): mounted, 768 px and up, reduced motion
 * off, WebGL available, context not lost. If it fails the fallback stays
 * and the scene module is never imported.
 */
function HeroGraph({ heroRef }: { heroRef: RefObject<HTMLElement | null> }) {
  const mounted = useMounted();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const reduced = usePrefersReducedMotion();
  const [contextLost, setContextLost] = useState(false);
  const gate = mounted && desktop && !reduced && !contextLost && hasWebGL();
  const [Scene, setScene] = useState<HeroSceneComponent | null>(null);

  useEffect(() => {
    if (!gate || Scene !== null) return;
    let cancelled = false;
    const cancelIdle = whenIdle(() => {
      loadHeroScene()
        .then((module) => {
          if (!cancelled) setScene(() => module.HeroScene);
        })
        .catch(() => {
          // Chunk failed to load: the static graph simply stays.
        });
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [gate, Scene]);

  if (!gate || Scene === null) return <HeroGraphFallback className="absolute inset-0" />;
  return <SceneLayer Scene={Scene} heroRef={heroRef} onFallback={() => setContextLost(true)} />;
}

function SceneLayer({
  Scene,
  heroRef,
  onFallback,
}: {
  Scene: HeroSceneComponent;
  heroRef: RefObject<HTMLElement | null>;
  onFallback: () => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const inView = useInView(boxRef);
  const visible = usePageVisible();
  const finePointer = useMediaQuery(FINE_POINTER_QUERY);
  const pointer = useRef({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const [faded, setFaded] = useState(false);

  // Remove the fallback once the canvas has faded in over it.
  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => setFaded(true), TUNING.motion.fadeInMs + 50);
    return () => window.clearTimeout(id);
  }, [ready]);

  // Mouse parallax input: passive listener on the hero, only while in view
  // and with a fine hovering pointer.
  useEffect(() => {
    const hero = heroRef.current;
    const current = pointer.current;
    if (!finePointer || !inView || hero === null) return;
    let box: DOMRect | null = null;
    const invalidate = () => {
      box = null;
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
      box ??= hero.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      current.x = Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width) * 2 - 1));
      current.y = Math.max(-1, Math.min(1, ((event.clientY - box.top) / box.height) * 2 - 1));
    };
    const onLeave = () => {
      current.x = 0;
      current.y = 0;
    };
    hero.addEventListener("pointerenter", invalidate, { passive: true });
    hero.addEventListener("pointermove", onMove, { passive: true });
    hero.addEventListener("pointerleave", onLeave, { passive: true });
    window.addEventListener("resize", invalidate, { passive: true });
    window.addEventListener("scroll", invalidate, { passive: true });
    return () => {
      hero.removeEventListener("pointerenter", invalidate);
      hero.removeEventListener("pointermove", onMove);
      hero.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", invalidate);
      window.removeEventListener("scroll", invalidate);
      onLeave();
    };
  }, [finePointer, inView, heroRef]);

  return (
    <>
      {faded ? null : <HeroGraphFallback className="absolute inset-0" />}
      <div
        ref={boxRef}
        aria-hidden="true"
        data-hero-scene=""
        className={`pointer-events-none absolute inset-0 transition-opacity ease-out ${ready ? "opacity-100" : "opacity-0"}`}
        style={{ transitionDuration: `${TUNING.motion.fadeInMs}ms` }}
      >
        <Scene pointer={pointer} running={inView && visible} onReady={() => setReady(true)} onFallback={onFallback} />
      </div>
    </>
  );
}
