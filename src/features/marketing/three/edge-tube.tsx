"use client";

import { useLayoutEffect, useMemo } from "react";

import { createEdgeGeometry } from "@/features/marketing/three/geometry";
import { TUNING } from "@/features/marketing/three/tuning";

/**
 * One thin tube along an edge's cubic curve (design.md item 3). `draw`
 * (0..1) limits how much of the tube is drawn, from the source end, through
 * the geometry's draw range (the story scene grows it with scroll in L3).
 */
export function EdgeTube({ edgeIndex, draw = 1 }: { edgeIndex: number; draw?: number }) {
  const geometry = useMemo(() => createEdgeGeometry(edgeIndex), [edgeIndex]);
  useLayoutEffect(() => {
    const total = geometry.getIndex()?.count ?? 0;
    const fraction = Math.max(0, Math.min(1, draw));
    // Whole triangles only (index count is a multiple of 3).
    geometry.setDrawRange(0, Math.floor((total * fraction) / 6) * 6);
  }, [geometry, draw]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial
        color={TUNING.colors.edge}
        transparent
        opacity={TUNING.materials.edgeOpacity}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}
