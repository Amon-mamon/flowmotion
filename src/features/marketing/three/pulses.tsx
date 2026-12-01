"use client";

import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, Object3D, type InstancedMesh } from "three";

import { createPulseGeometry } from "@/features/marketing/three/geometry";
import { cubicPoint, edgeCurve, GRAPH_EDGES, pulseState } from "@/features/marketing/three/layout";
import { TUNING } from "@/features/marketing/three/tuning";

/**
 * Small coral pulses travelling along the edges (design.md item 3): one
 * instanced mesh for all of them. Each fades in and out by blending its
 * colour from the background to coral and scaling with the same strength.
 */
export function Pulses() {
  const ref = useRef<InstancedMesh>(null);
  const perEdge = Math.max(1, Math.round(TUNING.pulses.perEdge));
  const count = GRAPH_EDGES.length * perEdge;
  const geometry = useMemo(() => createPulseGeometry(), []);
  const curves = useMemo(() => GRAPH_EDGES.map((_, i) => edgeCurve(i)), []);
  const scratch = useMemo(
    () => ({
      dummy: new Object3D(),
      from: new Color(TUNING.colors.pulseFadeFrom),
      to: new Color(TUNING.colors.pulse),
      color: new Color(),
    }),
    [],
  );

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    // Allocate instance colours once.
    for (let i = 0; i < count; i += 1) mesh.setColorAt(i, scratch.from);
  }, [count, scratch]);

  useLayoutEffect(() => () => geometry.dispose(), [geometry]);

  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (mesh === null) return;
    const t = clock.getElapsedTime();
    const { dummy, from, to, color } = scratch;
    for (let e = 0; e < curves.length; e += 1) {
      for (let p = 0; p < perEdge; p += 1) {
        const i = e * perEdge + p;
        const { progress, strength } = pulseState(e, p, t);
        const at = cubicPoint(curves[e]!, progress);
        dummy.position.set(at[0], at[1], at[2]);
        dummy.scale.setScalar(Math.max(0.0001, strength));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, color.copy(from).lerp(to, strength));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={ref} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}
