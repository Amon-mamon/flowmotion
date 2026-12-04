import { cn } from "cn";
import { CheckCheckIcon, CheckIcon, TriangleAlertIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { FLOW_COPY } from "@/features/flows/copy";
import { levelLabel } from "@/features/flows/test-run-format";
import type { TestLevel } from "@/schemas/test-run";

/**
 * Level badge (design.md "Flow page" header, Phase 4): "Valid" outlined in the
 * accent with a check icon; "Simulated" filled with the accent and a
 * double-check icon. The text is always present and the icon is decorative.
 * In `compact` mode (flow list rows) both levels are outlined, 6 px radius,
 * and "Valid" uses the muted border and text.
 */
export function LevelBadge({ level, compact = false }: { level: TestLevel; compact?: boolean }) {
  const simulated = level === "simulated";
  const Icon = simulated ? CheckCheckIcon : CheckIcon;
  return (
    <Badge
      data-level={level}
      variant={simulated && !compact ? "default" : "outline"}
      className={cn(
        simulated && !compact
          ? "bg-primary text-primary-foreground"
          : compact
            ? simulated
              ? "border-primary bg-transparent text-primary"
              : "border-border bg-transparent text-muted-foreground"
            : "border-primary bg-transparent text-primary",
        compact ? "rounded-md font-normal" : "rounded-lg",
      )}
    >
      <Icon aria-hidden="true" />
      {levelLabel(level)}
    </Badge>
  );
}

/** "Test found problems" tag (design.md "Flows page", Phase 4): accent text with an alert icon. */
export function TestProblemsBadge() {
  return (
    <Badge data-test-problems="true" variant="outline" className="rounded-md border-border bg-transparent text-primary">
      <TriangleAlertIcon aria-hidden="true" />
      {FLOW_COPY.testFoundProblems}
    </Badge>
  );
}
