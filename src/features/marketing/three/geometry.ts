import { BufferGeometry, CubicBezierCurve3, Shape, ShapeGeometry, SphereGeometry, TubeGeometry, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { edgeCurve, type Cubic } from "@/features/marketing/three/layout";
import { TUNING } from "@/features/marketing/three/tuning";

/**
 * Procedural geometry for the hero graph (no model files, no loaders).
 * Built once and shared; the triangle budget test counts these.
 */

const S = TUNING.shapes;

export function createNodeGeometry(): BufferGeometry {
  return new RoundedBoxGeometry(S.nodeSize, S.nodeSize, S.nodeDepth, S.nodeSegments, S.nodeRadius);
}

function roundedRect(shape: Shape, size: number, radius: number) {
  const h = size / 2;
  const r = Math.min(radius, h);
  shape.moveTo(-h + r, -h);
  shape.lineTo(h - r, -h);
  shape.quadraticCurveTo(h, -h, h, -h + r);
  shape.lineTo(h, h - r);
  shape.quadraticCurveTo(h, h, h - r, h);
  shape.lineTo(-h + r, h);
  shape.quadraticCurveTo(-h, h, -h, h - r);
  shape.lineTo(-h, -h + r);
  shape.quadraticCurveTo(-h, -h, -h + r, -h);
  return shape;
}

/** The small coral square on a dark node's face. */
export function createFaceSquareGeometry(): BufferGeometry {
  return new ShapeGeometry(roundedRect(new Shape(), S.faceSquareSize, S.faceSquareSize * 0.25), 4);
}

/** Thin outline ring on a dark node's front face. */
export function createOutlineGeometry(): BufferGeometry {
  const outer = roundedRect(new Shape(), S.nodeSize, S.nodeRadius);
  const inner = roundedRect(new Shape(), S.nodeSize - S.outlineWidth * 2, Math.max(0, S.nodeRadius - S.outlineWidth));
  outer.holes.push(inner);
  return new ShapeGeometry(outer, 6);
}

export function toCurve(c: Cubic): CubicBezierCurve3 {
  const v = (p: Cubic[number]) => new Vector3(p[0], p[1], p[2]);
  return new CubicBezierCurve3(v(c[0]), v(c[1]), v(c[2]), v(c[3]));
}

export function createEdgeGeometry(edgeIndex: number): TubeGeometry {
  return new TubeGeometry(toCurve(edgeCurve(edgeIndex)), S.edgeSegments, S.edgeRadius, S.edgeRadialSegments, false);
}

export function createPulseGeometry(): BufferGeometry {
  return new SphereGeometry(S.pulseRadius, 12, 8);
}

export function triangleCount(geometry: BufferGeometry): number {
  const index = geometry.getIndex();
  return (index ? index.count : geometry.getAttribute("position").count) / 3;
}
