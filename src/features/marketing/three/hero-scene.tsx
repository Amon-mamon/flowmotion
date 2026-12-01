"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type { Group } from "three";

import { FlowGraph } from "@/features/marketing/three/flow-graph";
import type { HeroSceneProps } from "@/features/marketing/three/gate";
import { damp, floatOffset, GRAPH_NODES, tiltTarget } from "@/features/marketing/three/layout";
import { QualityProvider } from "@/features/marketing/three/quality";
import { TUNING } from "@/features/marketing/three/tuning";

/**
 * Hero 3D scene (design.md "Landing 3D redesign" items 3 and 9). Loaded only
 * through the dynamic `import()` in `gate.ts`, after mount and only when the
 * 3D gate passes. Decorative: the wrapper in the hero is aria-hidden and takes
 * no pointer events; the pointer comes in as a normalised ref from a passive
 * listener on the hero section.
 */


const deg = (d: number) => (d * Math.PI) / 180;
const L = TUNING.lights;
const CAM = TUNING.camera;
const TRIGGER = GRAPH_NODES.find((n) => n.kind === "trigger")!.position;

function Rig({ pointer }: { pointer: HeroSceneProps["pointer"] }) {
  const group = useRef<Group>(null);
  const tilt = useRef({ x: 0, y: 0 });
  useFrame(({ clock }, delta) => {
    const g = group.current;
    if (g === null) return;
    const dt = Math.min(delta, 0.1);
    const target = tiltTarget(pointer.current ?? { x: 0, y: 0 });
    tilt.current.x = damp(tilt.current.x, target.x, TUNING.motion.tiltDamping, dt);
    tilt.current.y = damp(tilt.current.y, target.y, TUNING.motion.tiltDamping, dt);
    let scrollLean = 0;
    if (TUNING.motion.scrollTiltDegrees !== 0 && window.innerHeight > 0) {
      const progress = Math.max(0, Math.min(1, window.scrollY / window.innerHeight));
      scrollLean = deg(TUNING.motion.scrollTiltDegrees) * progress;
    }
    g.rotation.set(deg(CAM.baseRotation[0]) + tilt.current.x - scrollLean, deg(CAM.baseRotation[1]) + tilt.current.y, deg(CAM.baseRotation[2]));
    g.position.y = floatOffset(clock.getElapsedTime());
  });
  return (
    <group ref={group} scale={CAM.scale}>
      <pointLight
        color={TUNING.colors.rimLight}
        intensity={L.coralPoint}
        distance={L.coralPointDistance}
        decay={2}
        position={[TRIGGER[0] + L.coralPointOffset[0], TRIGGER[1] + L.coralPointOffset[1], TRIGGER[2] + L.coralPointOffset[2]]}
      />
      <FlowGraph />
    </group>
  );
}

export function HeroScene({ pointer, running, onReady, onFallback }: HeroSceneProps) {
  return (
    <Canvas
      frameloop={running ? "always" : "never"}
      dpr={[1, 1.5]}
      shadows={false}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      camera={{ position: [...CAM.position], fov: CAM.fov, near: 0.1, far: 50 }}
      style={{ pointerEvents: "none" }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
        gl.domElement.addEventListener(
          "webglcontextlost",
          (event) => {
            event.preventDefault();
            onFallback();
          },
          { once: true },
        );
        window.requestAnimationFrame(() => onReady());
      }}
    >
      <ambientLight intensity={L.ambient} />
      <directionalLight color={TUNING.colors.keyLight} intensity={L.key} position={[...L.keyPosition]} />
      {L.rim > 0 ? <directionalLight color={TUNING.colors.rimLight} intensity={L.rim} position={[...L.rimPosition]} /> : null}
      <QualityProvider>
        <Rig pointer={pointer} />
      </QualityProvider>
    </Canvas>
  );
}
