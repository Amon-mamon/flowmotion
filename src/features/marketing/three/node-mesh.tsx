"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { DoubleSide, Object3D, type InstancedMesh } from "three";

import {
  createFaceSquareGeometry,
  createNodeGeometry,
  createOutlineGeometry,
} from "@/features/marketing/three/geometry";
import type { Vec3 } from "@/features/marketing/three/layout";
import { TUNING } from "@/features/marketing/three/tuning";

/**
 * Hero graph nodes shaped like the FlowMark (design.md item 3): the trigger
 * is one solid coral rounded box; the steps are dark satin rounded boxes
 * (instanced, shared geometry and material) with a thin outline and a small
 * coral square on the front face. No glass, no transmission, no transparency.
 */

const C = TUNING.colors;
const M = TUNING.materials;
const FRONT = TUNING.shapes.nodeDepth / 2 + 0.002;

export function TriggerNode({ position }: { position: Vec3 }) {
  const geometry = useMemo(() => createNodeGeometry(), []);
  return (
    <mesh geometry={geometry} position={position}>
      <meshStandardMaterial
        color={C.triggerNode}
        emissive={C.triggerNode}
        emissiveIntensity={M.triggerEmissive}
        roughness={M.triggerRoughness}
        metalness={M.triggerMetalness}
        toneMapped={false}
      />
    </mesh>
  );
}

function useInstances(ref: React.RefObject<InstancedMesh | null>, positions: readonly Vec3[], z = 0) {
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const dummy = new Object3D();
    positions.forEach((p, i) => {
      dummy.position.set(p[0], p[1], p[2] + z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [ref, positions, z]);
}

export function DarkNodes({ positions }: { positions: readonly Vec3[] }) {
  const body = useRef<InstancedMesh>(null);
  const outline = useRef<InstancedMesh>(null);
  const square = useRef<InstancedMesh>(null);
  const geometries = useMemo(
    () => ({ body: createNodeGeometry(), outline: createOutlineGeometry(), square: createFaceSquareGeometry() }),
    [],
  );
  useInstances(body, positions);
  useInstances(outline, positions, FRONT);
  useInstances(square, positions, FRONT + 0.001);
  const count = positions.length;
  return (
    <>
      <instancedMesh ref={body} args={[geometries.body, undefined, count]}>
        <meshStandardMaterial color={C.darkNode} roughness={M.darkRoughness} metalness={M.darkMetalness} />
      </instancedMesh>
      <instancedMesh ref={outline} args={[geometries.outline, undefined, count]}>
        <meshBasicMaterial
          color={C.darkNodeOutline}
          side={DoubleSide}
          transparent={M.outlineOpacity < 1}
          opacity={M.outlineOpacity}
          toneMapped={false}
        />
      </instancedMesh>
      <instancedMesh ref={square} args={[geometries.square, undefined, count]}>
        <meshBasicMaterial color={C.faceSquare} toneMapped={false} />
      </instancedMesh>
    </>
  );
}
