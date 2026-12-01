import { Badge } from "@/components/ui/badge";
import { SIZE_LABEL } from "@/features/automation/copy";
import type { AutomationSize } from "@/schemas/recommendation";

const FILLED_BARS: Readonly<Record<AutomationSize, number>> = {
  quick: 1,
  standard: 2,
  advanced: 3,
};

/** Decorative three-bar icon: 1, 2, or 3 bars filled (design.md, Phase 3c). */
function SizeBars({ filled }: { filled: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3" data-size-bars={filled}>
      {[4, 7, 10].map((height, index) => (
        <rect
          key={height}
          x={1 + index * 4}
          y={12 - height}
          width="2.5"
          height={height}
          rx="0.5"
          fill="currentColor"
          className={index < filled ? "text-foreground" : "text-border"}
        />
      ))}
    </svg>
  );
}

/** Size badge (design.md, Phase 3c): outlined, three-bar icon, then the label. */
export function SizeBadge({ size }: { size: AutomationSize }) {
  return (
    <Badge data-size={size} variant="outline" className="rounded-lg bg-transparent text-foreground">
      <SizeBars filled={FILLED_BARS[size]} />
      {SIZE_LABEL[size]}
    </Badge>
  );
}
