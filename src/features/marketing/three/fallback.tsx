import { edgeCurve, GRAPH_EDGES, GRAPH_NODES, type Vec3 } from "@/features/marketing/three/layout";
import { TUNING } from "@/features/marketing/three/tuning";

/**
 * Static hero graph (design.md "Landing 3D redesign" item 7): the same five
 * nodes and edges as the 3D scene, as a flat inline SVG with no animation.
 * Server-safe, no 3D import. Shown in the server HTML and first paint, and
 * permanently when the 3D gate fails (below 768 px, reduced motion, no
 * WebGL, context lost). Colours come from the CSS tokens.
 */

const UNIT = 84;
const WIDTH = 800;
const HEIGHT = 400;
const toX = (x: number) => WIDTH / 2 + x * UNIT;
const toY = (y: number) => HEIGHT / 2 - y * UNIT;
const pt = (v: Vec3) => `${toX(v[0]).toFixed(1)} ${toY(v[1]).toFixed(1)}`;

export function HeroGraphFallback({ className }: { className?: string }) {
  const size = TUNING.shapes.nodeSize * UNIT;
  const radius = TUNING.shapes.nodeRadius * UNIT;
  const square = TUNING.shapes.faceSquareSize * UNIT;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-hero-fallback=""
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
      fill="none"
      className={["pointer-events-none size-full", className].filter(Boolean).join(" ")}
    >
      <g stroke="var(--fm-accent)" strokeWidth={2} strokeLinecap="round" opacity={TUNING.materials.edgeOpacity}>
        {GRAPH_EDGES.map((_, i) => {
          const c = edgeCurve(i);
          return <path key={i} d={`M ${pt(c[0])} C ${pt(c[1])}, ${pt(c[2])}, ${pt(c[3])}`} />;
        })}
      </g>
      {GRAPH_NODES.map((node) => {
        const x = toX(node.position[0]) - size / 2;
        const y = toY(node.position[1]) - size / 2;
        return node.kind === "trigger" ? (
          <rect key={node.id} x={x} y={y} width={size} height={size} rx={radius} fill="var(--fm-accent)" />
        ) : (
          <g key={node.id}>
            <rect
              x={x}
              y={y}
              width={size}
              height={size}
              rx={radius}
              fill="var(--fm-surface-2)"
              stroke="var(--fm-border)"
              strokeWidth={1.5}
            />
            <rect
              x={x + size / 2 - square / 2}
              y={y + size / 2 - square / 2}
              width={square}
              height={square}
              rx={square * 0.25}
              fill="var(--fm-accent)"
            />
          </g>
        );
      })}
    </svg>
  );
}
